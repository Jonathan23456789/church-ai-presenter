"""
Local offline microphone speech-to-text using faster-whisper + Silero VAD.
"""

from typing import Optional
import numpy as np


class LocalVoiceEngine:
    def __init__(self, model_size: str = "small", device: str = "auto"):
        self.model_size = model_size
        self.device = device
        self._model = None
        self._vad_model = None

    def load(self) -> None:
        from faster_whisper import WhisperModel
        from silero_vad import load_silero_vad

        if self._model is None:
            compute = "float16" if self.device == "cuda" else "int8"
            self._model = WhisperModel(self.model_size, device=self.device, compute_type=compute)
        if self._vad_model is None:
            self._vad_model = load_silero_vad()

    def is_speech(self, audio_chunk_16k: np.ndarray, threshold: float = 0.5) -> bool:
        if self._vad_model is None:
            self.load()
        import torch

        tensor = torch.from_numpy(audio_chunk_16k.astype(np.float32))
        prob = float(self._vad_model(tensor, 16000).item())
        return prob >= threshold

    def transcribe_pcm16k(self, audio: np.ndarray, language: Optional[str] = "ar") -> str:
        if self._model is None:
            self.load()
        segments, _ = self._model.transcribe(
            audio,
            language=language,
            beam_size=5,
            vad_filter=True,
            initial_prompt="افتحوا إنجيل يوحنا، مزمور، رسالة رومية، ترنيمة، الآية التالية",
        )
        return " ".join(seg.text.strip() for seg in segments).strip()
