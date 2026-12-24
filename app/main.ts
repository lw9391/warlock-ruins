const canvas = document.querySelector<HTMLCanvasElement>('#view');
if (!canvas?.getContext('webgl2')) throw new Error('This game needs WebGL 2.');
