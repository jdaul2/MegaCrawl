"""
Records what creatures say, with two voice models that take turns on the graphics card; can be stopped and started again.

  npx tsx tools/voice-script.ts WORK/script.json      what there is to record
  QWEN_PYTHON record.py act WORK                      acted by Qwen3-TTS VoiceDesign, as each situation asks (WORK/model)
  CHATTER_PYTHON record.py match WORK                 given the one voice of their actor by Chatterbox (tools/voices/refs)
  QWEN_PYTHON record.py pack WORK public              the creature's throat, then one file for each actor: public/voices, public/data/voices.json

With other programs on the card, SHARE=0.56 BATCH=3 keeps act within what they leave.

No real person's voice is in any of it: the voices in refs were made up by the same model from a description.
"""
import concurrent.futures, json, os, re, subprocess, sys, time, zlib
import numpy as np

SR = 24000
WHO = {
    "orc": "A brutal male orc warrior with a deep, hoarse, gravelly voice from the back of the throat.",
    "goblin": "A small, scrawny goblin with a high, scratchy, nasal, squeaky voice, talking fast and restlessly.",
    "ogre": "A gigantic, slow-witted male ogre with an extremely deep, booming, rumbling bass voice and clumsy, heavy speech.",
    "elf": "An ancient, aristocratic male elf with a clear, cold, silken, light baritone voice.",
    "naga": "A large serpent creature with a low, wet, throaty, gurgling voice, drawing out its words.",
    "undead": "An ancient dead king who can only whisper. The whole line is an unvoiced, breathy whisper, close to the ear, never spoken aloud.",
    "demon": "A male demon with a deep, rasping, snarling, theatrical voice.",
    "man": "A middle-aged man with a warm, low, weathered voice.",
    "woman": "A middle-aged woman with a warm, low, slightly husky, weathered voice.",
}
# How it is acted, by situation
ON = {
    "notice": "Suddenly spotting an intruder: alarmed and aggressive, calling out loudly.", "again": "Recognising an old enemy, with grim satisfaction, loudly.",
    "taunt": "In the middle of a fight, out of breath, taunting the enemy with contempt.", "gloat": "Having just landed a heavy blow: gloating, triumphant, with a cruel laugh in the voice.",
    "hurt": "Having just been badly hit: crying out in pain, then furious.", "dying": "Badly wounded, gasping for air, in pain, desperate.", "flee": "Running away in panic, shouting breathlessly.",
    "beg": "Begging for life, voice trembling and breaking, close to tears.", "lastwords": "Dying. The last breath, weak and broken, fading away at the end.", "avenge": "Having just seen a friend killed: screaming with grief and rage.",
    "shaken": "Having just seen a friend killed: in shock, voice shaking, barely believing it.", "search": "Hunting somebody who hides nearby: low, tense, threatening, listening between the words.",
    "lost": "Giving up a search: letting out a breath, annoyed and uneasy.", "triumph": "Standing over a beaten enemy: breathing heavily, grimly satisfied.", "missed": "Dodging a blow: mocking, laughing at the enemy.",
    "seeRead": "Seeing an enemy read a magic scroll in the middle of a fight: alarmed, shouting to stop it.", "seeDrink": "Seeing an enemy gulp down a potion mid-fight: scornful, shouting.",
    "allySeeRead": "To a companion who just read a magic scroll: curious and a little wary.", "allySeeDrink": "To a companion who just drank a potion: concerned, quiet.",
    "rumor": "Passing on a rumour to a fellow traveller, in a low, confiding voice, as if telling a story by a fire. Intrigued, a little uneasy.",
    "body": "Coming upon a fresh body in a dark corridor: shocked, hushed, looking around for whoever did it.", "wreck": "Finding something smashed that was whole a while ago: puzzled, suspicious, muttering.",
    "rise": "Getting up from a campfire with a groan and calling the others to their feet: brisk, weary, half joking.", "settle": "Coming to a campfire after a long cold walk and sitting down: a sigh of relief.",
    "quarrel": "Quarrelling with a comrade over something petty: heated, getting louder, squaring up to them.", "yield": "Giving in after a short scuffle with a comrade: winded, hurt pride, hands up.",
    "crow": "Having just won a short scuffle with a comrade: out of breath, smug, then letting it go.", "onlook": "Watching two comrades come to blows: calling out to them.", "drop": "Breaking off a quarrel: a huff of breath, letting it be.",
    "joke": "Sharing a joke with a comrade on watch: playful, good timing, barely holding back laughter.", "praise": "Telling a comrade something kind that is hard to say: gruff, sincere, a little shy.",
    "weather": "Noticing weather blowing in from outside, deep in a dungeon: wondering, quiet, a little homesick.",
    "moon": "Glancing out at a moon that has a face and seems to stare back: hushed, uneasy, creeped out, half to themselves.",
    "vista": "Stepping out onto a high balcony after days underground, breathing fresh air and taking in a vast view: awed, relieved, quietly glad.",
    "dusk": "Standing on a balcony at dusk, watching the sky glow and fade: calm, hushed, wistful, at peace for a moment.",
    "mutter": "Alone in the dark, muttering under the breath, tired and lost in thought, trailing off.", "dream": "Asleep, mumbling drowsily and slurring in a dream.",
    "allyIdle": "To a trusted companion, quietly, warm and wary in a dangerous place.", "allyFight": "To a companion in battle: fired up, shouting over the noise.", "allyWorry": "Frightened for a badly wounded companion, shouting urgently.",
    "allyHurt": "Wounded in battle, calling for help through gritted teeth.", "allyCheer": "After winning a fight: relieved, proud, catching the breath.", "allyMourn": "A companion has just died: heartbroken, voice breaking.",
    "noise": "Startled by a sudden deafening blast of trumpets in the dark: alarmed, on edge, calling out to the others.", "racket": "Flinching from a deafening noise, hands over the ears, shouting furiously at whoever makes it.",
    "orbTaken": "Watching an intruder lift the Orb of Zot, the treasure of the whole dungeon, from its pedestal: horrified, disbelieving, shouting the alarm.",
    "allyOrb": "To a companion who has just lifted the Orb of Zot after a long, deadly journey: breathless and awed, then urgent, knowing everything will now come after them.",
    "quake": "The whole dungeon suddenly rumbles and shakes, dust falling from the ceiling: startled and uneasy, looking up and around.",
    "allyQuake": "To a companion while the dungeon shakes and dust falls around them, fleeing with a stolen treasure: tense, urgent, pushing them on.",
    "allyMoon": "On a tower top at night, as a vast moon with a face comes down out of the sky toward them, staring: pure terror, the voice cracking, barely able to breathe.",
    "mercOrb": "A sellsword who was friendly a moment ago catches sight of the Orb of Zot in your hands: greed takes over, sudden and ugly, turning on you with a drawn blade.",
    "whosThere": "Startled by a voice in the dark: nervous, hushed, alert.", "reThreat": "Answering a threat with a sneer.", "reMercy": "Answering a plea for mercy: cold and pitiless.", "reWho": "Giving an answer proudly and menacingly.",
    "shopGreet": "A trader greeting a rare customer in a dangerous dungeon: kind, relieved, welcoming, a little hushed.", "shopHawk": "A trader recommending wares, friendly and persuasive, with a smile.", "shopBrowse": "A trader speaking gently and patiently to a customer.",
    "shopBought": "A trader after a sale: pleased and sincere, wishing well.", "shopPoor": "A trader refusing with real regret.", "shopDanger": "A trader in sudden fear of a monster, shouting a warning.", "shopRobbed": "A trader who has just been attacked: outraged, betrayed, shouting.",
    "shopThreat": "A trader who is being threatened: frightened but trying to stay calm.", "shopThanks": "A trader saying farewell, warm and a little worried for the customer.", "shopHaggle": "A trader standing firm, with a weary sigh.",
    "topic": "Talking quietly with a comrade on watch: natural, casual, with real feeling, as in an intimate film scene.",
    "unique ": "In a fight, to the enemy, with great personality, theatrical and intense.", "unique killed": "Dying, with the last breath.", "unique triumphant": "Standing over a beaten enemy, savouring it.",
    "unique fleeing": "Running away in panic.", "unique friendly": "To a trusted companion, warmly.",
}
REST = "Reacting at once to what somebody has just said, with strong feeling, not like reading."
MOOD = {
    "angry": "Furious, spitting the words.", "scared": "Terrified, the voice shaking.", "sad": "Full of sorrow, the voice heavy.", "happy": "Delighted, with a smile in the voice.", "laugh": "Laughing while speaking.",
    "shocked": "Gasping, stunned.", "disgusted": "Revolted.", "thoughtful": "Hesitating, with pauses to think.", "neutral": "",
}
# Those with a tail of their own need no second voice: a whisper has none.
WHISPERS = {"undead"}


def syllables(t): return sum(max(1, len(re.findall(r"[aeiouy]+", re.sub(r"e$", "", w)))) for w in re.findall(r"[a-z']+", t.lower()))
def spoken(t):
    """As the model should read it: shouting in capitals is spelled out by some models."""
    t = t.replace("*", "").replace("\\", "").replace(" / ", ", ")
    return re.sub(r"\b[A-Z]{2,}\b", lambda m: m[0].lower(), t) if re.search(r"[A-Z]{2}", t) else t
def script(work): return json.load(open(os.path.join(work, "script.json"), encoding="utf8"))
def path(work, kind, t):
    d = os.path.join(work, kind, t["actor"]); os.makedirs(d, exist_ok=True); return os.path.join(d, t["key"] + ".wav")
def ends(x):
    import librosa
    return librosa.effects.trim(x, top_db=42)[0]


def fits(x, text):
    """Neither cut off nor babbling on: as long as so many words may take."""
    n, s = syllables(text), len(x) / SR
    return np.isfinite(x).all() and np.abs(x).max() > 0.02 and 0.09 * n <= s <= 2.2 + 0.62 * n


def act(work):
    import librosa, soundfile as sf, torch
    from qwen_tts import Qwen3TTSModel
    torch.cuda.set_per_process_memory_fraction(float(os.environ.get("SHARE", 0.8)))      # beyond the card's own memory everything becomes very slow
    m = Qwen3TTSModel.from_pretrained(os.path.join(work, "model"), device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa")
    todo = [t for t in script(work) if not os.path.exists(path(work, "acted", t))]
    # Alike in length, so that nobody waits for the longest; the common lines before those of single characters.
    todo.sort(key=lambda t: (bool(t["who"]), len(t["text"]) // 12, t["actor"]))
    print(len(todo), "to act", flush=True); began = time.time(); done = odd = 0; size = int(os.environ.get("BATCH", 12)); queue = [(t, 0) for t in todo]; kept = {}
    while queue:
        now, queue = queue[:size], queue[size:]
        how = [" ".join(x for x in (WHO[t["actor"]], ON.get(t["on"], REST), MOOD[t["mood"]]) if x) for t, _ in now]
        torch.manual_seed(zlib.crc32((now[0][0]["actor"] + now[0][0]["key"]).encode()) + 7 * now[0][1])
        most = max(syllables(t["text"]) for t, _ in now)
        try: wavs, sr = m.generate_voice_design(text=[spoken(t["text"]) for t, _ in now], language=["English"] * len(now), instruct=how, max_new_tokens=int(12.5 * (3 + 0.65 * most)))
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache(); queue = now + queue; size = max(1, size // 2); print("batches of", size, flush=True); continue
        for (t, tries), x in zip(now, wavs):
            x = np.asarray(x, np.float32); x = librosa.resample(x, orig_sr=sr, target_sr=SR) if sr != SR else x
            y = ends(x) if np.abs(x).max() > 0 else x
            if not fits(y, t["text"]):
                if tries < 3: queue.append((t, tries + 1)); continue
                odd += 1; print("odd:", t["actor"], t["key"], round(len(y) / SR, 1), t["text"], flush=True)
                if not np.isfinite(y).all() or np.abs(y).max() <= 0.02: continue
            sf.write(path(work, "acted", t), y, SR); done += 1
        if torch.cuda.memory_reserved() > min(5.2e9, float(os.environ.get("SHARE", 0.8)) * 7.2e9): torch.cuda.empty_cache()
        print(f"{done}/{len(todo)}  {(time.time() - began) / max(1, done):.2f} s each, {odd} odd", flush=True)
    print("acted", done, flush=True)


def match(work):
    import soundfile as sf, torch
    from chatterbox.vc import ChatterboxVC
    vc = ChatterboxVC.from_pretrained("cuda"); n = 0; began = time.time()
    todo = [t for t in script(work) if t["actor"] not in WHISPERS and os.path.exists(path(work, "acted", t)) and not os.path.exists(path(work, "matched", t))]
    todo.sort(key=lambda t: t["actor"]); actor = None; print(len(todo), "to match", flush=True)
    for t in todo:
        if t["actor"] != actor: actor = t["actor"]; vc.set_target_voice(os.path.join(os.path.dirname(os.path.abspath(__file__)), "refs", actor + ".wav"))
        torch.manual_seed(1); y = vc.generate(path(work, "acted", t)).squeeze(0).cpu().numpy()
        sf.write(path(work, "matched", t), y, SR); n += 1
        if n % 100 == 0: print(f"{n}/{len(todo)}  {(time.time() - began) / n:.2f} s each", flush=True)
    print("matched", n, flush=True)


# ---------------------------------------------------------------- the creature's throat
def band(x, lo=None, hi=None, n=2):
    from scipy.signal import butter, sosfilt
    if lo: x = sosfilt(butter(n, lo, "highpass", fs=SR, output="sos"), x)
    if hi: x = sosfilt(butter(n, hi, "lowpass", fs=SR, output="sos"), x)
    return x
def even(x, to=0.14):
    big = np.abs(x) > 0.01; loud = np.sqrt(np.mean(x[big] ** 2)) if big.any() else 1e-3
    return (np.tanh(x * (to / loud) * 1.1) / 1.1).astype(np.float32)
def body(x, k):
    import librosa
    return librosa.resample(x.astype(np.float32), orig_sr=SR, target_sr=int(round(SR / k)), res_type="soxr_hq") if abs(k - 1) > 0.005 else x
def tempo(x, t, tmp):
    import soundfile as sf
    if abs(t - 1) < 0.03: return x
    a, b = tmp + "_a.wav", tmp + "_b.wav"; sf.write(a, x, SR)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", a, "-af", f"rubberband=tempo={t}", "-ar", str(SR), b], check=True)
    return sf.read(b, dtype="float32")[0]
def mix(a, b, k):
    n = max(len(a), len(b)); return np.pad(a, (0, n - len(a))) + k * np.pad(b, (0, n - len(b)))
def drift(n, step, lo, hi, rng): return np.interp(np.arange(n), np.arange(n // step + 2) * step, rng.uniform(lo, hi, n // step + 2))
def growl(x, depth, hz, drive):
    """Vocal folds that flap: the voice is torn at an unsteady rate, more so when loud."""
    n = len(x); rng = np.random.default_rng(3); ph = np.cumsum(2 * np.pi * hz * (1 + drift(n, 1200, -0.28, 0.28, rng)) / SR)
    env = band(np.abs(x), hi=18); env = env / (env.max() + 1e-6); s = np.sin(ph)
    y = x * (1 - depth * np.clip(env * 1.6, 0, 1) * (0.5 + 0.5 * np.sign(s) * np.abs(s) ** 0.4)); y = y / (np.abs(y).max() + 1e-6)
    return 0.45 * y + 0.55 * np.tanh(y * drive) / np.tanh(drive)
def flutter(x):
    """A wet throat: the voice trembles unevenly, the higher tones more."""
    n = len(x); rng = np.random.default_rng(4); t = np.arange(n); x = band(x, hi=6000); ph = 2 * np.pi * np.cumsum(drift(n, 2400, 17, 29, rng)) / SR
    deep = drift(n, 1500, 0.3, 0.8, rng); f = 0.5 + 0.5 * np.sin(ph); w = np.interp(t - (1 + np.sin(ph)) * 0.00055 * SR, t, x, left=0)
    return band(w, hi=750) * (1 - 0.45 * deep * f) + band(w, 750) * (1 - deep * f)
def whisper(x):
    """Voice turned into breath: the mouth's shape is kept, the hum of the throat is taken out."""
    import librosa
    n, hop = 1024, 128; mag = np.abs(librosa.stft(x.astype(np.float32), n_fft=n, hop_length=hop))
    c = np.fft.irfft(np.log(mag + 1e-5), axis=0); c[48:-48] = 0; env = np.exp(np.fft.rfft(c, axis=0).real)
    air = librosa.stft(np.random.default_rng(2).normal(0, 1, len(x)).astype(np.float32), n_fft=n, hop_length=hop)
    f = librosa.fft_frequencies(sr=SR, n_fft=n)[:, None]; tilt = np.clip(f / 900, 0.12, 1.6) * np.where(f > 6500, 0.4, 1)
    y = librosa.istft(air / (np.abs(air).mean() + 1e-6) * env * tilt, hop_length=hop, length=len(x)); return y / (np.abs(y).max() + 1e-6) * np.abs(x).max()
TAIL = 1.2
def ghost(x, voiced):
    """A whisper, and a long faint tail behind it."""
    from scipy.signal import fftconvolve
    w = 0.85 * whisper(x) + 0.1 * band(x, 200) if voiced > 0.15 else x
    pad = np.pad(band(w, 180, 7000), (0, int(SR * TAIL))); n = len(pad); rng = np.random.default_rng(1); ln = int(SR * 1.9); t = np.arange(n)
    ir = band(rng.normal(0, 1, ln) * np.exp(-np.linspace(0, 6.5, ln)) * np.clip(np.arange(ln) / (SR * 0.05), 0, 1), 350, 3500); ir /= np.sqrt((ir ** 2).sum())
    return pad + 0.25 * np.interp(t - 0.0055 * SR * (1 + np.sin(2 * np.pi * 0.7 * t / SR)), t, pad, left=0) + 0.3 * fftconvolve(pad, ir)[:n]
# How much larger a body than the recorded one, and how high it may get when it shouts
BODY = {"orc": (0.92, 240), "goblin": (1.12, 600), "ogre": (0.8, 125), "elf": (1, 260), "naga": (0.94, 220), "undead": (1, 999), "demon": (0.88, 260), "man": (1, 300), "woman": (1, 480)}
# How high each one's takes usually come out, before the body is changed (Hz, the median over all of them)
TYPICAL = {"orc": 165, "goblin": 404, "ogre": 102, "elf": 104, "naga": 106, "undead": 128, "demon": 225, "man": 108, "woman": 178}


def finish(job):
    import librosa, soundfile as sf
    src, out, actor = job; x = ends(sf.read(src, dtype="float32")[0]); f, v, _ = librosa.pyin(x, fmin=55, fmax=600, sr=SR); voiced = float(np.mean(v)); f = f[v & ~np.isnan(f)]; pitch = float(np.median(f)) if len(f) > 8 else 0
    k, top = BODY[actor]
    # Too high for this voice: most often the pitch was misheard an octave up, so listen again within its range.
    if pitch * k > top:
        f, v, _ = librosa.pyin(x, fmin=55, fmax=TYPICAL[actor] * 2.2, sr=SR); f = f[v & ~np.isnan(f)]
        if len(f) > 8: pitch = min(pitch, float(np.median(f)))
    # A shout is brought down a little, never so far that the speaker turns into somebody else.
    if pitch * k > top: k = max(k * 0.85, top / pitch)
    # One read far below the rest is brought up a little towards them.
    elif actor not in WHISPERS and 0 < pitch < TYPICAL[actor] * 0.75: k *= min(1.15, TYPICAL[actor] * 0.75 / pitch)
    y = body(x, k); y = tempo(y, (1 / k) ** 0.6, out) if k < 1 else y; y = np.asarray(y, np.float64); secs = len(y) / SR
    if actor == "orc": y = 0.6 * y + 0.4 * growl(y, 0.35, 42, 2.0) * np.abs(y).max()
    elif actor == "ogre": y = mix(y, band(y, hi=170), 0.6)
    elif actor == "naga": y = 0.35 * y + 0.65 * flutter(y)
    elif actor == "undead": y = ghost(y, voiced)
    elif actor == "demon": y = mix(y, tempo(body(y, 0.74), 1 / 0.74, out), 0.5)
    z = even(y); e = min(len(z), 600); z[-e:] *= np.linspace(1, 0, e); sf.write(out + ".wav", z, SR)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", out + ".wav", "-c:a", "libopus", "-b:a", "28k", "-application", "voip", out + ".ogg"], check=True)
    for s in (".wav", "_a.wav", "_b.wav"):
        if os.path.exists(out + s): os.remove(out + s)
    json.dump([round(secs, 2), round(pitch * k), round(voiced, 2)], open(out + ".json", "w"))


def pack(work, public):
    jobs = []; ready = []
    for t in script(work):
        src = path(work, "acted" if t["actor"] in WHISPERS else "matched", t); out = path(work, "done", t)[:-4]
        if not os.path.exists(src): continue
        ready.append((t, out))
        if not os.path.exists(out + ".json"): jobs.append((src, out, t["actor"]))
    print(len(jobs), "to finish", flush=True)
    with concurrent.futures.ProcessPoolExecutor(max(1, (os.cpu_count() or 4) - 2)) as ex:
        for i, _ in enumerate(ex.map(finish, jobs, chunksize=4), 1):
            if i % 200 == 0: print(i, flush=True)
    table = {}; os.makedirs(os.path.join(public, "voices"), exist_ok=True)
    for actor in WHO:
        at = 0; table[actor] = {}
        with open(os.path.join(public, "voices", actor + ".bin"), "wb") as f:
            for t, out in ready:
                if t["actor"] != actor: continue
                d = open(out + ".ogg", "rb").read(); f.write(d); table[actor][t["key"]] = [at, len(d), json.load(open(out + ".json"))[0]]; at += len(d)
        print(actor, len(table[actor]), "lines", round(at / 1e6, 1), "MB", flush=True)
    json.dump(table, open(os.path.join(public, "data", "voices.json"), "w"), separators=(",", ":"))


if __name__ == "__main__":
    {"act": act, "match": match, "pack": pack}[sys.argv[1]](*sys.argv[2:])
