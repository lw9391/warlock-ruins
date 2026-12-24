/** The browser's name and version as a person knows them, from its long description of itself. */
export function browserName(userAgent: string): string {
  // Edge also calls itself Chrome, and Chrome calls itself Safari, so the order matters.
  const names = [
    ['Edge', /Edg\/(\d+)/],
    ['Firefox', /Firefox\/(\d+)/],
    ['Chrome', /Chrome\/(\d+)/],
    ['Safari', /Version\/(\d+).*Safari/],
  ] as const;
  for (const [name, pattern] of names) {
    const version = pattern.exec(userAgent)?.[1];
    if (version !== undefined) return `${name} ${version}`;
  }
  return userAgent;
}
