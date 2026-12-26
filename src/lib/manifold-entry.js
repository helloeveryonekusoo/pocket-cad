import Module from 'manifold-3d/manifold.js';
import wasm from 'manifold-3d/manifold.wasm';
export default async () => { const m = await Module({ wasmBinary: wasm, locateFile: f => f }); m.setup(); return m; };
