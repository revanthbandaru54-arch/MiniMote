from abc import ABC, abstractmethod
from collections.abc import Iterator
import io
from pathlib import Path
import threading
import time
import wave


def create_pcm_wav_bytes(
    pcm_frames: bytes,
    sample_rate: int = 16000,
    channels: int = 1,
    sampwidth: int = 2,
) -> bytes:
    """Wrap raw PCM frames into an in-memory WAV container (zero client disk writes)."""
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(sampwidth)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_frames)
    return buffer.getvalue()


class LiveAudioCapturer(ABC):
    @abstractmethod
    def chunks(
        self,
        stop_event: threading.Event,
        chunk_seconds: int = 8,
    ) -> Iterator[tuple[int, float, bytes]]:
        """Yield (chunk_index, offset_sec, wav_bytes) until stop_event is set or EOF."""
        raise NotImplementedError


class WavFileReplayCapturer(LiveAudioCapturer):
    """Slice an existing .wav recording into live chunks for deterministic simulation/testing."""

    def __init__(self, wav_path: str | Path, realtime_sleep: bool = False) -> None:
        self.wav_path = Path(wav_path)
        self.realtime_sleep = realtime_sleep

    def chunks(
        self,
        stop_event: threading.Event,
        chunk_seconds: int = 8,
    ) -> Iterator[tuple[int, float, bytes]]:
        with wave.open(str(self.wav_path), "rb") as wf:
            channels = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            sample_rate = wf.getframerate()
            frames_per_chunk = max(1, int(sample_rate * chunk_seconds))

            chunk_index = 0
            offset_sec = 0.0
            while not stop_event.is_set():
                pcm = wf.readframes(frames_per_chunk)
                if not pcm:
                    break
                wav_bytes = create_pcm_wav_bytes(
                    pcm,
                    sample_rate=sample_rate,
                    channels=channels,
                    sampwidth=sampwidth,
                )
                frame_count = len(pcm) // max(1, channels * sampwidth)
                yield chunk_index, round(offset_sec, 2), wav_bytes
                offset_sec += frame_count / float(sample_rate)
                chunk_index += 1
                if self.realtime_sleep and not stop_event.is_set():
                    time.sleep(min(chunk_seconds, 0.25))


class SoundDeviceCapturer(LiveAudioCapturer):
    """Live microphone capture using optional sounddevice + numpy packages."""

    def __init__(self, sample_rate: int = 16000, channels: int = 1) -> None:
        self.sample_rate = sample_rate
        self.channels = channels

    def chunks(
        self,
        stop_event: threading.Event,
        chunk_seconds: int = 8,
    ) -> Iterator[tuple[int, float, bytes]]:
        try:
            import numpy as np  # type: ignore[import-not-found]
            import sounddevice as sd  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "Live microphone capture requires optional packages: "
                "uv pip install sounddevice numpy"
            ) from exc

        chunk_index = 0
        offset_sec = 0.0
        frames_per_chunk = int(self.sample_rate * chunk_seconds)

        while not stop_event.is_set():
            recording = sd.rec(
                frames_per_chunk,
                samplerate=self.sample_rate,
                channels=self.channels,
                dtype="int16",
            )
            waited = 0.0
            while waited < chunk_seconds and not stop_event.is_set():
                time.sleep(0.1)
                waited += 0.1
            sd.stop()

            pcm_bytes = np.asarray(recording, dtype=np.int16).tobytes()
            if pcm_bytes:
                wav_bytes = create_pcm_wav_bytes(
                    pcm_bytes,
                    sample_rate=self.sample_rate,
                    channels=self.channels,
                    sampwidth=2,
                )
                yield chunk_index, round(offset_sec, 2), wav_bytes
                offset_sec += waited
                chunk_index += 1
