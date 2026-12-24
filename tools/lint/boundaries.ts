import path from 'node:path';
import type { Rule } from 'eslint';

/** What one folder may import. Anything not listed is refused. */
interface Allowed {
  /** Folders that may be imported freely. The folder itself always may. */
  readonly folders?: readonly string[];
  /** Folders from which only types may be imported. */
  readonly types?: readonly string[];
  /** npm packages, including their subpaths. */
  readonly packages?: readonly string[];
}

/** The table in docs/ARCHITECTURE.md, section 2. Change both together. */
export const BOUNDARIES: Readonly<Record<string, Allowed>> = {
  game: { packages: ['@dimforge/rapier3d-compat'] },
  levels: { types: ['game'] },
  render: { types: ['game', 'levels'], packages: ['three'] },
  audio: { types: ['game', 'levels'], packages: ['three'] },
  ui: { types: ['game', 'levels'], packages: ['preact'] },
  app: {
    folders: ['game', 'levels', 'render', 'audio', 'ui'],
    packages: ['three', 'preact', '@dimforge/rapier3d-compat'],
  },
};

const isTest = (file: string): boolean => /\.test\.tsx?$/.test(file);

const packageName = (source: string): string =>
  source
    .split('/')
    .slice(0, source.startsWith('@') ? 2 : 1)
    .join('/');

interface ImportLike {
  readonly source: unknown;
  readonly typeOnly: boolean;
}

/** Reads the fields this rule needs from any of the nodes that can import something. */
function readImport(node: Rule.Node): ImportLike {
  const raw = node as unknown as {
    source?: { value?: unknown } | null;
    importKind?: string;
    exportKind?: string;
    specifiers?: readonly { importKind?: string; exportKind?: string }[];
  };
  const specifiers = raw.specifiers ?? [];
  const typeOnly =
    raw.importKind === 'type' ||
    raw.exportKind === 'type' ||
    (specifiers.length > 0 &&
      specifiers.every((item) => item.importKind === 'type' || item.exportKind === 'type'));
  return { source: raw.source?.value, typeOnly };
}

export const boundariesRule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      folder: '{{from}}/ may not import from {{to}}/ (docs/ARCHITECTURE.md, section 2).',
      typesOnly:
        '{{from}}/ may import only types from {{to}}/: write `import type` (docs/ARCHITECTURE.md, section 2).',
      package: '{{from}}/ may not import the package "{{to}}" (docs/ARCHITECTURE.md, section 2).',
      unknown: '{{from}}/ may not import a path that is worked out while running.',
      extension: 'Relative imports carry their extension: "{{to}}".',
    },
  },
  create(context) {
    const file = path.relative(context.cwd, context.filename);
    const from = file.split(path.sep)[0] ?? '';
    const allowed = BOUNDARIES[from];

    function check(node: Rule.Node, source: unknown, typeOnly: boolean): void {
      if (typeof source !== 'string') {
        if (allowed) context.report({ node, messageId: 'unknown', data: { from } });
        return;
      }
      const isPath = source.startsWith('.') || source.startsWith('/');
      if (isPath && path.extname(source) === '') {
        context.report({ node, messageId: 'extension', data: { to: source } });
      }
      if (!allowed) return;

      if (!isPath) {
        const to = packageName(source);
        if (allowed.packages?.includes(to) || (to === 'vitest' && isTest(file))) return;
        context.report({ node, messageId: 'package', data: { from, to } });
        return;
      }

      const absolute = source.startsWith('/')
        ? path.join(context.cwd, source)
        : path.resolve(path.dirname(context.filename), source);
      const to = path.relative(context.cwd, absolute).split(path.sep)[0] ?? '';
      if (to === from || allowed.folders?.includes(to)) return;
      if (!allowed.types?.includes(to)) {
        context.report({ node, messageId: 'folder', data: { from, to } });
      } else if (!typeOnly) {
        context.report({ node, messageId: 'typesOnly', data: { from, to } });
      }
    }

    function checkStatement(node: Rule.Node): void {
      const { source, typeOnly } = readImport(node);
      // `export const x = 1` is also an ExportNamedDeclaration, without a source.
      if (source !== undefined) check(node, source, typeOnly);
    }

    return {
      ImportDeclaration: checkStatement,
      ExportNamedDeclaration: checkStatement,
      ExportAllDeclaration: checkStatement,
      ImportExpression(node: Rule.Node) {
        check(node, readImport(node).source, false);
      },
      TSImportType(node: Rule.Node) {
        check(node, readImport(node).source, true);
      },
      // import x = require('y')
      TSExternalModuleReference(node: Rule.Node) {
        check(
          node,
          (node as unknown as { expression: { value?: unknown } }).expression.value,
          false,
        );
      },
      // import.meta.glob('../game/*.ts') imports without an import statement.
      'CallExpression[callee.object.type="MetaProperty"][callee.property.name=/^glob/]'(
        node: Rule.Node,
      ) {
        if (allowed) context.report({ node, messageId: 'unknown', data: { from } });
      },
    };
  },
};
