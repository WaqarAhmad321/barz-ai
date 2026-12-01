/* global AudioWorkletProcessor, currentFrame, registerProcessor */
// The recorder's capture processor: posts each render quantum with the context frame it starts at.
// It is a same-origin file because the production Content-Security-Policy (script-src 'self')
// refuses worklet modules from blob: URLs.
class BarzCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.port.onmessage = (event) => {
      this.on = event.data === "start";
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (this.on && input && input.length > 0) {
      const channels = input.map((channel) => channel.slice());
      this.port.postMessage(
        { frame: currentFrame, channels },
        channels.map((channel) => channel.buffer),
      );
    }
    return true;
  }
}

registerProcessor("barz-capture", BarzCapture);
