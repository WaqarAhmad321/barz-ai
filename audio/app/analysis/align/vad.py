from dataclasses import dataclass

import numpy as np
import onnxruntime as ort

VAD_SAMPLE_RATE = 16_000
VAD_CHUNK_SAMPLES = 512
VAD_CONTEXT_SAMPLES = 64
VAD_STATE_SHAPE = (2, 1, 128)
VAD_FRAME_S = VAD_CHUNK_SAMPLES / VAD_SAMPLE_RATE
SPEECH_THRESHOLD = 0.5
MIN_SPEECH_S = 0.1
MERGE_GAP_S = 0.3


@dataclass(frozen=True)
class SpeechRegion:
    start_s: float
    end_s: float


class SileroVad:
    """Silero VAD (MIT) on ONNX Runtime: speech probability per 32 ms chunk at 16 kHz."""

    def __init__(self, session: ort.InferenceSession) -> None:
        self._session = session

    def probabilities(self, audio_16k: np.ndarray) -> np.ndarray:
        chunks = -(-audio_16k.size // VAD_CHUNK_SAMPLES)
        padded = np.zeros(chunks * VAD_CHUNK_SAMPLES + VAD_CONTEXT_SAMPLES, dtype=np.float32)
        padded[VAD_CONTEXT_SAMPLES : VAD_CONTEXT_SAMPLES + audio_16k.size] = audio_16k
        state = np.zeros(VAD_STATE_SHAPE, dtype=np.float32)
        rate = np.array(VAD_SAMPLE_RATE, dtype=np.int64)
        output = np.empty(chunks, dtype=np.float32)
        for index in range(chunks):
            start = index * VAD_CHUNK_SAMPLES
            window = padded[start : start + VAD_CONTEXT_SAMPLES + VAD_CHUNK_SAMPLES][None, :]
            probability, state = self._session.run(
                None, {"input": window, "state": state, "sr": rate}
            )
            output[index] = float(probability.reshape(-1)[0])
        return output

    def regions(self, audio_16k: np.ndarray) -> list[SpeechRegion]:
        return speech_regions(self.probabilities(audio_16k))


def speech_regions(probabilities: np.ndarray) -> list[SpeechRegion]:
    active = probabilities >= SPEECH_THRESHOLD
    regions: list[SpeechRegion] = []
    index = 0
    while index < active.size:
        if not active[index]:
            index += 1
            continue
        end = index
        while end < active.size and active[end]:
            end += 1
        start_s, end_s = index * VAD_FRAME_S, end * VAD_FRAME_S
        if regions and start_s - regions[-1].end_s <= MERGE_GAP_S:
            regions[-1] = SpeechRegion(regions[-1].start_s, end_s)
        else:
            regions.append(SpeechRegion(start_s, end_s))
        index = end
    return [region for region in regions if region.end_s - region.start_s >= MIN_SPEECH_S]
