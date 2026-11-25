import type {
  AudioServiceClient,
  AudioServiceHealth,
} from "../../src/core/integrations/audio-service.js";

export class FakeAudioService implements AudioServiceClient {
  health: AudioServiceHealth = { status: "ok", storage_writable: true };

  checkHealth(): Promise<AudioServiceHealth> {
    return Promise.resolve(this.health);
  }
}
