// What is heard when a creature speaks. Every line has been recorded beforehand, by one of these actors; tools/voice-script.ts
// lists what there is to record. Names and numbers that change can't be recorded, so those lines are heard without them.
import { DATA } from "../data";
import type { Register } from "./lines";

export type Actor = "orc" | "goblin" | "ogre" | "elf" | "naga" | "undead" | "demon" | "man" | "woman";

/** Kinds that share a voice with others; everybody else is a person. */
const ACTORS: Record<string, Actor> = { orc: "orc", gnoll: "orc", goblin: "goblin", kobold: "goblin", ogre: "ogre", elf: "elf", holy: "elf", naga: "naga", undead: "undead", demon: "demon", draconian: "demon" };
export const actorFor = (kind: string, female: boolean): Actor => ACTORS[kind] ?? (female ? "woman" : "man");

/** The body each of them was recorded with; others of their kind are larger or smaller. */
export const BODY: Record<Actor, number> = { orc: 1, goblin: 0.75, ogre: 1.4, elf: 1, naga: 1.2, undead: 1, demon: 1.1, man: 1, woman: 1 };

/** By what is written in lines.ts: what is heard instead. Where words have only been left out, the names can still be read. */
export const SPOKEN: Record<string, string> = {
  "Another {foe} after the Orb.": "Another one after the Orb.",
  "Get the {foe}!": "Get the intruder!",
  "{Foe}! Me see {foe}!": "You! Me see you!",
  "A {foe}. How tedious.": "A visitor. How tedious.",
  "A {foe}, in our halls? Unthinkable.": "A stranger, in our halls? Unthinkable.",
  "Ooh! A {foe}! I saw it first!": "Ooh! Look! I saw it first!",
  "Run, {foe}. It is better when you run.": "Run. It is better when you run.",
  "Surround the {foe}!": "Surround it!",
  "{Friend}! Over here! We've got one!": "Over here! We've got one!",
  "{Friend}, take the left. I'll take the head.": "Take the left. I'll take the head.",
  "There's {many} of us and one of you.": "There's more of us than of you.",
  "{Friend}! Wake up! {Foe}!": "Wake up! Wake up! Food!",
  "Me get arms. {Friend} get legs.": "Me get arms. You get legs.",
  "Leave this one to me, {friend}.": "Leave this one to me.",
  "Look, {friend}. It has come all this way to die.": "Look. It has come all this way to die.",
  "You! You killed {dead}!": "You! You killed my friend!",
  "That's the {foe} that got {dead}!": "That's the one that killed our friend!",
  "{Dead} is still warm, and you come walking in here?": "The body is still warm, and you come walking in here?",
  "{Fallen} of us. You killed {fallen} of us!": "So many of us. You killed so many of us!",
  "Another one. That makes {fallen}.": "Another one. I've lost count.",
  "Hold still, {foe}!": "Hold still!",
  "See this {mine}? It's the last thing you'll see.": "See this? It's the last thing you'll see.",
  "This {mine} has killed better than you.": "This has killed better than you.",
  "I'll take that {weapon} from your dead hand.": "I'll take that from your dead hand.",
  "You hold that {weapon} like a farmer.": "You hold that like a farmer.",
  "That {weapon} will hang on my wall.": "That will hang on my wall.",
  "Where's your weapon, {foe}?": "Where's your weapon?",
  "{Foe} leaking!": "You leaking!",
  "{Friend}, get behind it!": "Get behind it!",
  "Keep it busy, {friend}!": "Keep it busy!",
  "After you, {friend}!": "After you!",
  "Go on, {friend}, I'm right behind you!": "Go on, I'm right behind you!",
  "This is for {dead}!": "This is for my friend!",
  "{Dead} was worth ten of you!": "My friend was worth ten of you!",
  "You'll answer for {dead}!": "You'll answer for my friend!",
  "{God} can't hear you down here.": "Your god can't hear you down here.",
  "Pray to {god}. It will not save you.": "Pray. It will not save you.",
  "Too slow, little {foe}!": "Too slow, little thing!",
  "OW! Bad {foe}!": "OW! Bad! Bad!",
  "{Friend}! Do something!": "Do something!",
  "{Friend}! Help me!": "Help me!",
  "{Friend}, I'm hurt bad!": "I'm hurt bad!",
  "{Friend}, hold it off! I'll get help!": "Hold it off! I'll get help!",
  "Fall back, {friend}!": "Fall back!",
  "Go away, {foe}! Go away!": "Go away! Go away!",
  "You already got {dead}! Isn't that enough?": "You already killed my friend! Isn't that enough?",
  "{Friend}... run...": "Run... run...",
  "{Friend}... avenge me...": "Avenge me...",
  "{Dead}! No!": "No! No!",
  "You killed {dead}!": "You killed my friend!",
  "{Dead}! I'll kill you for that!": "I'll kill you for that!",
  "You'll pay for {dead}!": "You'll pay for my friend!",
  "{Dead} broken! You break {dead}!": "Friend broken! You break friend!",
  "{Dead} was friend!": "That was friend!",
  "They got {dead}! Get 'em!": "They got one of us! Get 'em!",
  "{Dead}! Not {dead}!": "No! Not you!",
  "{Dead} was always careless.": "Always so careless.",
  "A waste. I had taught {dead} so much.": "A waste. I had taught that one so much.",
  "You will serve me in {dead}'s place. Your bones will.": "You will serve me in that one's place. Your bones will.",
  "Never liked {dead} anyway.": "Never liked that one anyway.",
  "{Dead}? {Dead}!": "Get up. Get up!",
  "It just... {dead} is just... gone.": "It just... they're just... gone.",
  "Did you see that? Did you see what it did to {dead}?": "Did you see that? Did you see what it did?",
  "That was for {dead}.": "That was for my friend.",
  "Rest now, {dead}. It's done.": "Rest now. It's done.",
  "{Foe}? Where {foe}?": "Where you? Where you go?",
  "Come out, {foe}... come out...": "Come out... come out...",
  "Spread out, {friend}.": "Spread out.",
  "{Friend}, did you hear that?": "Did you hear that?",
  "{Friend}, you see anything?": "You see anything?",
  "You take that side, {friend}.": "You take that side.",
  "It doesn't get to walk away. Not after {dead}.": "It doesn't get to walk away. Not after that.",
  "{Foe} gone. Me still hungry.": "Gone. Me still hungry.",
  "{Dead} should have been back by now.": "They should have been back by now.",
  "Miss you, {dead}. You old fool.": "Miss you. You old fool.",
  "{Goods}, traveller. Fairly priced.": "Good wares, traveller. Fairly priced.",
  "I'm {name}. Put your weapon away and have a look.": "Put your weapon away and have a look.",
  "I've heard of you. The {foe} with the runes.": "I've heard of you. The one with the runes.",
  "A fellow {foe}, down here. It does me good to see you.": "One of us, down here. It does me good to see you.",
  "{Goods}! Have a look, traveller!": "Have a look, traveller!",
  "{Ware}. {Price} gold.": "This one. At a fair price.",
  "May I show you this one? {Ware}.": "May I show you this one?",
  "I'm {name}. I deal in {goods}.": "I'm only a trader. This is my shop.",
  "{Name}. I've traded here longer than I care to remember.": "I've traded here longer than I care to remember.",
  "{Ware}. {Price} gold. Not one coin less.": "Not one coin less.",
  "I only sell {goods}. I can't help you with that.": "I can't help you with that.",
  "There's {enemies} of them!": "There's a lot of them!",
  "We lost {dead}.": "We lost a friend.",
  "{Dead} deserved better than this.": "Nobody deserves an end like this.",
  "Did {dead} ask for mercy? Did you listen?": "Did my friend ask for mercy? Did you listen?",
  "I'm {name}. Remember who killed you.": "Remember who killed you.",
  "I'm {name}. Pay me, and I fight at your side.": "Pay me, and I fight at your side.",
  "Paper won't help you, {foe}.": "Paper won't help you now.",
  "Drink up, {foe}. Last one you'll get.": "Drink up. Last one you'll get.",
  "{Name}. That's all you need to know.": "That's all you need to know.",
  "Me {name}! Me strong!": "Me strong!",
  "You may call me {name}, for as long as you can call anything.": "You may call me master, for as long as you can call anything.",
  "I was called {name}, when I was still called.": "I had a name, when I was still called.",
  "The stairs? {Wrongway}. Trust me.": "The stairs? Over there. Trust me.",
  "Tell that to {dead}.": "Tell that to the dead.",
  "Nobody cares, {foe}.": "Nobody cares.",
  "Let me think. {Way}": "{Way}",
  "You worry too much, {you}.": "You worry too much.",
  "{You}, do you ever wonder what's up there?": "Do you ever wonder what's up there?",
  "Did you take my whetstone, {you}?": "Did you take my whetstone?",
  "They say there's a {foe} on this floor.": "They say there's a stranger on this floor.",
  "Have you heard? A {foe} came down the stairs.": "Have you heard? Somebody came down the stairs.",
  "Then I hope it finds you first, {you}.": "Then I hope it finds you first.",
  "Where's {dead}?": "Where are the others?",
  "Have you seen {dead}?": "Have you seen the others?",
  "I found {dead}. What's left of {dead}.": "I found a body. What's left of it.",
  "{Dead} is dead, {you}.": "We've lost another one.",
  "Dead? We shared a fire only yesterday.": "Dead? We shared a fire only yesterday.",
  "A {foe}, by the footprints. With a {weapon}.": "A stranger, by the footprints. And armed.",
  "{Fallen}. I counted. {Fallen} of ours since the last bell.": "I counted. So many of ours, since the last bell.",
  "Stop counting, {you}. It doesn't help.": "Stop counting. It doesn't help.",
  "I can't stop. {Dead} was number {fallen}.": "I can't stop. There was another one today.",
  "Is it true what they say about that {foe}?": "Is it true what they say about that stranger?",
  "That's what {dead} said.": "That's what the last one said.",
  "It has a rune, that {foe}. Took it right from under them.": "It has a rune, that one. Took it right from under them.",
  "Three sixes. Pay up, {you}.": "Three sixes. Pay up.",
  "Those are your dice, {you}. I've seen your dice.": "Those are your dice. I've seen your dice.",
  "Did you pray today, {you}?": "Did you pray today?",
  "{You}.": "Hey.",
  "{You}! {You}!": "Hey! Hey!",
  "Me hungry, {you}.": "Me hungry.",
  "You are late, {you}.": "You are late.",
  "I finished the translation, {you}.": "I finished the translation.",
  "How did you die, {you}?": "How did you die?",
  "How many did you get this week, {you}?": "How many did you get this week?",
  "I'm going back up, {you}. I mean it this time.": "I'm going back up. I mean it this time.",
  "Don't feed them, {you}.": "Don't feed them.",
  "{You}. Did anybody lock it?": "Did anybody lock it?",
  "Just hold it, {you}.": "Just hold it.",
  "{You}? Did you hear something?": "Did you hear something?",
};

/** Every way in which a line with [one|or the other] can come out, and without what is only there for the eye. */
export function ways(line: string): string[] {
  const o = /\[([^\]]*\|[^\]]*)\]/.exec(line);
  return o ? o[1].split("|").flatMap((x) => ways(line.replace(o[0], x))) : [line.replace(/\\'/g, "'").replace(/\*/g, "")];
}

const words = (s: string) => s.toLowerCase().match(/[a-z']+/g) ?? [];
/** What is heard is what is written, only with less of it. */
export function partOf(heard: string, written: string): boolean {
  const all = words(written.replace(/\{\w+\}/g, " "));
  let i = 0;
  return words(heard).every((w) => { while (i < all.length && all[i] !== w) i++; return i++ < all.length; });
}

/** "nothing" and "bring" stay what they are. */
const WHOLE = /^(th|noth|someth|anyth|everyth|br|k|str|spr|sw|s|r|w|st|f|cl|sl)$/i;
/** Rough folk swallow half of it. */
export const dialect = (s: string, reg: Register): string => (reg !== "rough" ? s : s.replace(/\b(\w+)ing\b/g, (w, a: string) => (WHOLE.test(a) ? w : `${a}in'`)).replace(/\bthem\b/g, "'em").replace(/\byour\b/g, "yer"));

/** The name under which a recorded line is kept. */
export function clipKey(heard: string): string {
  let a = 2166136261, b = 5381;
  for (const c of words(heard).join(" ")) { const n = c.charCodeAt(0); a = Math.imul(a ^ n, 16777619); b = (Math.imul(b, 33) ^ n) >>> 0; }
  return (a >>> 0).toString(36) + (b % 46656).toString(36);
}

/** By actor and key: where in the actor's file it begins, how many bytes, and how many seconds it takes to say. */
export type Clips = Partial<Record<Actor, Record<string, [number, number, number]>>>;
export const clipOf = (a: Actor, key: string): [number, number, number] | undefined => DATA.voices?.[a]?.[key];
