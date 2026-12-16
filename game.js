// Standalone browser host for Tetris 3D.
// The game module exports init/frame, gfx primitives and arena helpers.

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d", { alpha: false });
const status = document.getElementById("status");
const WIDTH = 960;
const HEIGHT = 600;

function fit() {
  const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
  const w = Math.max(1, Math.floor(WIDTH * scale));
  const h = Math.max(1, Math.floor(HEIGHT * scale));
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.style.left = `${Math.floor((window.innerWidth - w) / 2)}px`;
  canvas.style.top = `${Math.floor((window.innerHeight - h) / 2)}px`;
  canvas.style.inset = "auto";
}
fit();
addEventListener("resize", fit);

const encoder = new TextEncoder();
const decoder = new TextDecoder();
let memory = null;
let moduleExports = null;

const frameCanvas = document.createElement("canvas");
const frameContext = frameCanvas.getContext("2d", { alpha: false });
let frameImage = null;

function presentPixels(width, height, colorAt) {
  if (frameCanvas.width !== width || frameCanvas.height !== height) {
    frameCanvas.width = width;
    frameCanvas.height = height;
    frameImage = null;
  }
  if (frameImage === null) frameImage = frameContext.createImageData(width, height);
  const data = frameImage.data;
  for (let i = 0; i < width * height; i += 1) {
    const rgb = colorAt(i);
    data[i * 4] = (rgb >> 16) & 0xff;
    data[i * 4 + 1] = (rgb >> 8) & 0xff;
    data[i * 4 + 2] = rgb & 0xff;
    data[i * 4 + 3] = 255;
  }
  frameContext.putImageData(frameImage, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(frameCanvas, 0, 0, WIDTH, HEIGHT);
}

function readString(pointer, length) {
  return decoder.decode(new Uint8Array(memory.buffer, pointer, length));
}

function fail(text) {
  status.textContent = text;
  status.classList.add("error");
}

const imports = {
  env: {
    gfx_clear(r, g, b) {
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    },
    gfx_disc(x, y, radius, r, g, b) {
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    },
    gfx_blit(pointer, width, height) {
      const view = new DataView(memory.buffer);
      presentPixels(width, height, (i) => view.getInt32(pointer + 8 + i * 8, true) >>> 0);
    },
    gfx_text(x, y, pointer, length, r, g, b) {
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.font = "600 16px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textBaseline = "top";
      ctx.fillText(readString(pointer, length), x, y);
    },
    gfx_w: () => WIDTH,
    gfx_h: () => HEIGHT,
    gfx_present() {},
    sin: Math.sin,
    cos: Math.cos,
  },
};

async function main() {
  const response = await fetch("./game.wasm");
  if (!response.ok) throw new Error(`cannot fetch game.wasm (${response.status})`);
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), imports);
  const exports = instance.exports;
  moduleExports = exports;
  memory = exports.memory;

  const alloc = (size, traced) => exports.core_alloc(size, traced);
  let world = exports.init();
  if (typeof exports.core_gc === "function") exports.core_gc(world, 0, 0);
  const keyCapacity = 64;
  const keyBuffer = alloc(4 + keyCapacity, 0);
  const mark = exports.core_mark();
  const held = new Set();

  const keyMap = {
    ArrowLeft: 1, KeyA: 1,
    ArrowRight: 2, KeyD: 2,
    ArrowUp: 3, KeyW: 3,
    ArrowDown: 4, KeyS: 4,
    Space: 32,
    KeyP: 112,
    KeyQ: 113,
    KeyE: 101,
    KeyZ: 122,
    KeyX: 120,
    KeyR: 114,
  };

  addEventListener("keydown", (event) => {
    const code = keyMap[event.code];
    if (code !== undefined) {
      held.add(code);
      event.preventDefault();
    }
  });
  addEventListener("keyup", (event) => {
    const code = keyMap[event.code];
    if (code !== undefined) {
      held.delete(code);
      event.preventDefault();
    }
  });
  addEventListener("blur", () => held.clear());

  status.textContent = "";
  let last = performance.now();
  let frames = 0;

  function step(now) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    const bytes = Uint8Array.from(held).slice(0, keyCapacity);
    exports.core_reset(mark);
    frames += 1;
    if (frames % 120 === 0 && typeof exports.core_gc === "function") {
      exports.core_gc(world, keyBuffer, 0);
    }
    const view = new DataView(memory.buffer);
    view.setInt32(keyBuffer, bytes.length, true);
    new Uint8Array(memory.buffer, keyBuffer + 4, bytes.length).set(bytes);
    world = exports.frame(world, keyBuffer, dt);
    requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

main().catch((error) => fail(String(error)));
