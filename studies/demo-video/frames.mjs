// This module runs in the page. Only the compositing surface is 2D. The source is the live WebGL world and HUD.
export function makeCapture(fps, encode) {
  const { host } = window.goldfantasy;
  const source = document.querySelector('#world');
  const hud = document.querySelector('[data-goldfantasy-hud]');
  const gl = source.getContext('webgl2'),
    info = gl?.getExtension('WEBGL_debug_renderer_info');
  if (!gl || host.canvas.renderer !== 'gl') throw Error('A WebGL 2 world is required');
  const canvas = new OffscreenCanvas(1920, 1080);
  const ctx = canvas.getContext('2d', { alpha: false });
  let frame = 0,
    failure,
    packets = [],
    bytes = 0,
    previousEncoded = -1;
  const inputs = [];
  const cursor = { x: 1120, y: 630, down: false };
  const update = (e) => {
    cursor.x = e.clientX;
    cursor.y = e.clientY;
    cursor.down = !!(e.buttons & 1);
  };
  for (const event of ['pointermove', 'pointerdown', 'pointerup'])
    window.addEventListener(event, update, true);
  for (const type of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup']) {
    window.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted) return;
        if (type.startsWith('key')) inputs.push([frame, type, e.code]);
        else if (type === 'wheel') inputs.push([frame, type, e.deltaX, e.deltaY]);
        else inputs.push([frame, type, e.clientX, e.clientY, e.button]);
      },
      true,
    );
  }
  // A white desktop arrow with a dark edge stays legible on both frost and torchlight.
  const arrow = new Path2D('M1 1 L1.5 24 L7.6 18.2 L12.2 28 L16.6 25.7 L11.8 16.6 L21 16 Z');
  function sync() {
    inputs.push([frame, 'present']);
    host.render(window.demoNow);
  }
  function composite() {
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    if (hud) ctx.drawImage(hud, 0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(cursor.x, cursor.y);
    if (cursor.down) ctx.scale(0.92, 0.92);
    ctx.fillStyle = cursor.down ? '#f5dfaf' : '#fff';
    ctx.strokeStyle = '#20242a';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.stroke(arrow);
    ctx.fill(arrow);
    ctx.restore();
  }
  const encoder = encode
    ? new VideoEncoder({
        output(chunk) {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          packets.push(data);
          bytes += data.length;
        },
        error(e) {
          failure = e.message;
        },
      })
    : null;
  if (encoder)
    encoder.configure({
      codec: 'avc1.42002a',
      width: 1920,
      height: 1080,
      framerate: fps,
      bitrate: fps === 60 ? 16000000 : 11000000,
      latencyMode: 'realtime',
      avc: { format: 'annexb' },
    });
  function takeBytes() {
    if (failure) throw Error(failure);
    const data = new Uint8Array(bytes);
    let at = 0;
    for (const packet of packets) {
      data.set(packet, at);
      at += packet.length;
    }
    bytes = 0;
    packets = [];
    return data.toBase64();
  }
  return {
    driver: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
    get frame() {
      return frame;
    },
    cursor,
    inputs,
    sync,
    async advance(n, rehearsal, write = true) {
      let drew = 0,
        normal = false;
      for (let i = 0; i < n; i++) {
        // Long gestures can cross dawn. Stop between frames for a real Tab before a battle tick can run at ×2.
        if (window.pilot?.normalBeforeDawn(1 / fps)) {
          normal = true;
          break;
        }
        window.demoNow += 1 / fps;
        // Rehearsal still uses the real app simulation, fixed ticks, camera and controls.
        if (rehearsal && frame % (fps * 12) !== 0) {
          goldfantasy.app.render(host.width, host.height, window.demoNow);
          // Photograph this frame without publishing a new picking snapshot to the replayed controls.
          if (encoder && write) host.present(false);
        } else host.render(window.demoNow);
        if (encoder && write) {
          composite();
          const pic = new VideoFrame(canvas, { timestamp: Math.round((frame * 1000000) / fps) });
          encoder.encode(pic, { keyFrame: previousEncoded !== frame - 1 || frame % (2 * fps) === 0 });
          previousEncoded = frame;
          pic.close();
          if (encoder.encodeQueueSize > 8)
            await new Promise((resolve) => encoder.addEventListener('dequeue', resolve, { once: true }));
        }
        if (failure) throw Error(failure);
        frame++;
        drew++;
      }
      return { data: bytes > 512000 ? takeBytes() : '', drew, normal };
    },
    async still(pictureOnly = false) {
      if (pictureOnly) host.present(false);
      else sync();
      composite();
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return new Uint8Array(await blob.arrayBuffer()).toBase64();
    },
    async flush() {
      await encoder?.flush();
      return takeBytes();
    },
    async finish() {
      if (encoder) {
        await encoder.flush();
        encoder.close();
      }
      return takeBytes();
    },
  };
}
