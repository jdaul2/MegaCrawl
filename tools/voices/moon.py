"""
The moon's voice at the very end: something that whispers like a person and isn't one, made up by Qwen3-TTS VoiceDesign
from a description (no real person's voice).

  QWEN_PYTHON moon.py WORK public          several takes of each line in WORK/moon (those already made are kept), the chosen
                                           one in public/audio/moon/N.ogg
  QWEN_PYTHON moon.py WORK public fresh    make every take again

A take is only chosen if a speech recogniser (Whisper, through transformers) hears the line's words in it.

Each line is then made stranger here: the chosen take whispered (its pitch taken out, the breath kept), the same take
an octave and a bit lower under it, and another take of the line, out of step and higher, faintly beside it. The echo
is added in the game, where it can fill the open air around the tower.
"""
import json, os, subprocess, sys
import numpy as np

SR = 24000
VOICE = ("An eerie, inhuman voice speaking in a hoarse, breathy whisper, very close, as if at your ear. It sounds like "
         "something imitating a person and not quite getting it right: uneven rhythm, odd stresses, a dry rasp, soft hisses "
         "on the s sounds. Slow, unsettling and patient.")
# What is said (the captions keep their dots), and how.
LINES = [
    ("You did well to make it this far.", "Pleased, drawing out the words."),
    ("And for returning the Orb of Zot.", "Hungry, lingering on the Orb of Zot."),
    ("Well, one of them, at least.", "With a breathy, broken little laugh in it."),
    ("But now it is time for you to return.", "Very slow and final, a long hiss at the end."),
    ("As did the others.", "Barely audible, flat and cold."),
    # When the Orb has been charged, and nothing it does can touch you.
    ("What have you done?", "Shaken, the whisper cracking, almost a hiss of disbelief."),
    ("That was not yours to wake.", "Low and venomous, slow, each word bitten off."),
]
TAKES = 4


def words(t):
    return "".join(c for c in t.lower() if c.isalpha() or c == " ").split()


def main(work, public, fresh=False):
    import librosa, soundfile as sf, torch
    from transformers import pipeline
    asr = pipeline("automatic-speech-recognition", model="openai/whisper-base.en", device=0)
    heard = lambda x: words(asr({"raw": librosa.resample(x, orig_sr=SR, target_sr=16000), "sampling_rate": 16000}, generate_kwargs={"max_new_tokens": 40})["text"])
    out = os.path.join(work, "moon"); os.makedirs(out, exist_ok=True)
    have = lambda i, k: not fresh and os.path.exists(os.path.join(out, f"{i}_{k}.wav"))
    m = None
    if not all(have(i, k) for i in range(len(LINES)) for k in range(TAKES)):
        from qwen_tts import Qwen3TTSModel
        m = Qwen3TTSModel.from_pretrained(os.path.join(work, "model"), device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa")
    dst = os.path.join(public, "audio", "moon"); os.makedirs(dst, exist_ok=True)
    lengths = {}
    for i, (text, how) in enumerate(LINES):
        takes = []
        for k in range(TAKES):
            if have(i, k):
                takes.append(sf.read(os.path.join(out, f"{i}_{k}.wav"), dtype="float32")[0])
                continue
            torch.manual_seed(9500 + 31 * i + k)
            wavs, sr = m.generate_voice_design(text=[text], language=["English"], instruct=[VOICE + " " + how], max_new_tokens=400)
            x = np.asarray(wavs[0], np.float32)
            x = librosa.resample(x, orig_sr=sr, target_sr=SR) if sr != SR else x
            x = librosa.effects.trim(x, top_db=42)[0]
            sf.write(os.path.join(out, f"{i}_{k}.wav"), x, SR)
            takes.append(x)
            print(i, k, round(len(x) / SR, 2), flush=True)
        # Neither rushed nor dragging: the take nearest the middle length of those that are not broken; and the next for the other voice.
        good = [x for x in takes if np.isfinite(x).all() and np.abs(x).max() > 0.02 and len(x) > 0.5 * SR] or takes
        said = [x for x in good if heard(x) == words(text)]
        print(i, "heard right in", len(said), "of", len(good), flush=True)
        pool = said or good
        mid = np.median([len(x) for x in pool])
        good.sort(key=lambda x: (not any(x is y for y in said), abs(len(x) - mid)))
        x = strange(good[0], good[1] if len(good) > 1 else good[0])
        x = x / max(1e-6, np.abs(x).max()) * 0.9
        e = min(len(x), 600); x[-e:] *= np.linspace(1, 0, e)
        wav = os.path.join(out, f"{i}.wav"); sf.write(wav, x, SR)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-c:a", "libopus", "-b:a", "48k", os.path.join(dst, f"{i}.ogg")], check=True)
        lengths[i] = round(len(x) / SR, 2)
    json.dump(lengths, open(os.path.join(out, "lengths.json"), "w"))
    print("lengths", lengths, flush=True)


def whisper(x):
    """The breath without the voice: each moment's spectrum kept, its phase thrown away."""
    import librosa
    S = librosa.stft(x, n_fft=1024, hop_length=256)
    rng = np.random.default_rng(7)
    y = librosa.istft(np.abs(S) * np.exp(2j * np.pi * rng.random(S.shape)), hop_length=256, length=len(x))
    return y / max(1e-6, np.abs(y).max())


def strange(x, other):
    import librosa
    n = len(x)
    low = librosa.effects.pitch_shift(x, sr=SR, n_steps=-7)
    # The other take, made as long as this one, but not in step with it.
    o = librosa.effects.time_stretch(other, rate=len(other) / n)[:n]
    o = librosa.effects.pitch_shift(np.pad(o, (0, n - len(o))), sr=SR, n_steps=3)
    lag = int(0.06 * SR)
    out = 0.85 * whisper(x) + 0.32 * x / max(1e-6, np.abs(x).max())
    out[lag:] += 0.38 * (low / max(1e-6, np.abs(low).max()))[:-lag]
    out += 0.16 * o / max(1e-6, np.abs(o).max())
    return out.astype(np.float32)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], len(sys.argv) > 3 and sys.argv[3] == "fresh")
