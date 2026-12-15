// What creatures say, and when. talk.ts looks for the rules that fit the moment; the more a rule asks for, the likelier it is
// to be taken. {words in braces} are filled in there, [a|b] is one or the other.
import type { Mood } from "../net/mood";
import type { Ctx } from "./talk";

export type Situation =
  /** Towards an enemy. */
  | "notice" | "again" | "taunt" | "gloat" | "hurt" | "dying" | "flee" | "beg" | "lastwords" | "avenge" | "shaken" | "search" | "lost" | "triumph" | "missed"
  /** They come upon somebody dead, or something broken. */
  | "body" | "wreck"
  /** On patrol: somebody by the fire gets the others up, and they come back to one. */
  | "rise" | "settle"
  /** After words have come to blows: whoever gives in, whoever doesn't, and somebody who looks on. Or they let it be. */
  | "yield" | "crow" | "onlook" | "drop"
  /** Trumpets out of nowhere; and from somebody they see. */
  | "noise" | "racket"
  /** The Orb of Zot is taken before their eyes, by an enemy or a friend; the dungeon shakes after it. */
  | "orbTaken" | "allyOrb" | "quake" | "allyQuake"
  /** On the tower top at the end (finale.ts): the moon coming for them. */
  | "allyMoon"
  /** Alone. */
  | "mutter" | "dream"
  /** On your side. */
  | "allyIdle" | "allyFight" | "allyWorry" | "allyHurt" | "allyCheer" | "allyMourn"
  /** Those for hire: to whoever comes by, and while they wait. */
  | "mercHail" | "mercIdle" | "mercOrb"
  /** Somebody reads a scroll or drinks a potion where they can see it; friends see it too. */
  | "seeRead" | "seeDrink" | "allySeeRead" | "allySeeDrink"
  /** What they've heard about the puzzles, scenes and mysteries of this floor and the dungeon; the weather blowing in; the moon outside at night. */
  | "rumor" | "weather" | "moon"
  /** Out on a balcony, or under the open sky: in the day, and at dusk or dawn. */
  | "vista" | "dusk"
  /** Bots, about what they do: given something, buying, joining a god, praying to theirs, opening a chest, putting on what they found, drinking from a fountain. */
  | "mateThanks" | "mateBuy" | "matePray" | "mateKneel" | "mateChest" | "mateGear" | "mateDrink"
  /** Answers to what you say. */
  | "reGreet" | "reThreat" | "reMercy" | "reWho" | "reWhere" | "reThanks" | "reSorry" | "reLaugh" | "reOther"
  | "allyReGreet" | "allyReWhere" | "allyReThanks" | "allyReOrder" | "allyReOther" | "whosThere"
  /** Behind a counter. */
  | "shopGreet" | "shopHawk" | "shopBrowse" | "shopBought" | "shopPoor" | "shopDanger" | "shopRobbed" | "shopWho" | "shopThanks" | "shopThreat" | "shopHaggle" | "shopOther";

/** How somebody talks. */
export type Register = "brute" | "rough" | "plain" | "high";

export interface Rule {
  on: Situation;
  /** Registers, kinds or traits, with spaces between: any of them. */
  who?: string;
  is?: (c: Ctx) => boolean;
  mood?: Mood;
  say: string[];
}

const deep = (c: Ctx) => c.depth >= 12;

export const RULES: Rule[] = [
  // ------------------------------------------------------------------ what has happened here
  { on: "body", who: "plain", mood: "scared", say: ["This one's still warm.", "Who did this?", "Dead. And not long ago.", "Stay close. Whatever did this is still here."] },
  { on: "body", who: "rough", mood: "shocked", say: ["Oi. This one's dead.", "That was no accident, that.", "Someone's been busy.", "Anybody see who did this? Anybody?"] },
  { on: "body", who: "brute", mood: "sad", say: ["It not get up.", "Who break this one?", "Hm. Still warm. Hm."] },
  { on: "body", who: "high", say: ["A careless death. Someone walks here.", "So. We are not alone.", "Cold already. No... not quite."] },
  { on: "body", who: "goblin kobold", mood: "scared", say: ["He owed me money!", "Oh no. Oh no no no.", "Is he sleeping? He's not sleeping."] },
  { on: "body", who: "orc", mood: "angry", say: ["Beogh take you, brother.", "Somebody answers for this."] },
  { on: "body", is: (c) => c.fallen >= 3, mood: "scared", say: ["Another one. That makes {fallen}.", "How many is that now?"] },
  { on: "wreck", who: "plain high", say: ["Somebody has been through here.", "This was whole this morning.", "Such a mess. And so recent."] },
  { on: "wreck", who: "rough", say: ["Who smashed that?", "That was ours, that was.", "I'm not clearing that up."] },
  { on: "wreck", who: "brute", say: ["Me not break this. Me think."] },
  // ------------------------------------------------------------------ somebody sees you
  { on: "notice", who: "plain", say: ["You there! Stop!", "Who goes there?", "Intruder!", "That is far enough.", "You shouldn't have come here.", "Another {foe} after the Orb."] },
  { on: "notice", who: "rough", say: ["Oi! Who's that?", "Look what's wandered in.", "Fresh meat!", "Get the {foe}!", "There! Over there!", "Well, well. [Dinner|Trouble|Company]."] },
  { on: "notice", who: "brute", say: ["{Foe}! Me see {foe}!", "Food walks in!", "Little thing come to be squashed.", "Me smash!", "You in wrong cave."] },
  { on: "notice", who: "high", say: ["A {foe}. How tedious.", "You trespass.", "So. Something still lives down here.", "Come closer. Let me look at you.", "Kneel, and it will be brief."] },
  { on: "notice", who: "elf", say: ["A {foe}, in our halls? Unthinkable.", "You track mud on floors older than your people."] },
  { on: "notice", who: "undead", say: ["Warm blood. I had almost forgotten the smell.", "You will lie here too.", "The living are so loud."] },
  { on: "notice", who: "demon", say: ["A soul. Still warm.", "Give me your name. You will not need it.", "You still smell of daylight."] },
  { on: "notice", who: "holy", say: ["You will be judged.", "Lay down your sins, or be parted from them."] },
  { on: "notice", who: "orc", say: ["For Beogh!", "Bring me that head!", "An enemy of the mines!"] },
  { on: "notice", who: "goblin", say: ["Ooh! A {foe}! I saw it first!", "Hey! Hey you! Give us your stuff!", "It's big! Why is it so big?"] },
  { on: "notice", who: "kobold", say: ["Tall one! Tall one!", "It sees us! Spears! Spears!"] },
  { on: "notice", who: "gnoll", say: ["Pack! To me! I have its scent!", "Run, {foe}. It is better when you run."] },
  { on: "notice", who: "draconian", say: ["Softskin. You dare?", "I'll have your bones for my hoard."] },
  { on: "notice", who: "naga", say: ["You step so loudly. I felt you from my nest.", "Ah. Something to hold."] },
  { on: "notice", who: "merfolk", say: ["Land-walker! The tide will have you.", "You're a long way from dry ground."] },
  { on: "notice", who: "dwarf", say: ["Get your grubby hands off my tunnels!"] },
  { on: "notice", who: "spriggan", say: ["Caught you, big feet!"] },
  { on: "notice", who: "rough plain", is: (c) => c.mates.length >= 2, say: ["Surround the {foe}!", "{Friend}! Over here! We've got one!", "{Friend}, take the left. I'll take the head.", "There's {many} of us and one of you."] },
  { on: "notice", who: "brute", is: (c) => c.mates.length >= 1, say: ["{Friend}! Wake up! {Foe}!", "Me get arms. {Friend} get legs."] },
  { on: "notice", who: "high", is: (c) => c.mates.length >= 1, say: ["Leave this one to me, {friend}.", "Look, {friend}. It has come all this way to die."] },
  { on: "notice", who: "craven", is: (c) => c.mates.length === 0, mood: "scared", say: ["Oh no. Oh no no no.", "Stay back! I'm warning you!", "Not now. Not on my watch."] },
  { on: "notice", who: "weary", say: ["They never stop coming.", "Not another one.", "Let's get this over with."] },
  { on: "notice", who: "sly", say: ["Easy now. I only want to talk.", "You look lost, friend. Come here."] },
  { on: "notice", who: "cruel", say: ["I'm going to take my time with you.", "Oh, I do hope you scream."] },
  { on: "notice", is: (c) => c.foeHp < 0.4, say: ["Look at the blood. Somebody started without us.", "You can barely stand!", "Half the work is done already."] },
  { on: "notice", is: (c) => c.foe.hasOrb, mood: "shocked", say: ["The Orb! It has the Orb!", "That isn't yours! Put it back!", "Don't let it reach the stairs!"] },
  { on: "notice", who: "rough", is: (c) => c.foe.hasOrb, mood: "angry", say: ["Thief! It's got the Orb!", "That's the Orb! Get it!", "Nobody leaves with that. Nobody!"] },
  { on: "notice", who: "brute", is: (c) => c.foe.hasOrb, mood: "angry", say: ["Orb! Give Orb!", "You take Orb? Me take head!"] },
  { on: "notice", who: "high", is: (c) => c.foe.hasOrb, mood: "angry", say: ["You carry what was never yours. Give it to me.", "So you are the one. Every voice down here is screaming your name."] },
  { on: "notice", who: "craven", is: (c) => c.foe.hasOrb, mood: "scared", say: ["It has the Orb. Oh, gods. It has the Orb."] },
  { on: "notice", is: (c) => c.much && c.foeHp > 0.5, mood: "scared", say: ["That's the one. That's the one they talk about.", "Nobody said it would be that one!", "We can't fight that. Nobody can fight that."] },
  { on: "notice", is: (c) => !!c.dead, mood: "angry", say: ["You! You killed {dead}!", "That's the {foe} that got {dead}!", "{Dead} is still warm, and you come walking in here?"] },
  { on: "notice", is: (c) => c.fallen >= 4, mood: "scared", say: ["So you're why it's gone so quiet.", "{Fallen} of us. You killed {fallen} of us!"] },
  { on: "notice", is: (c) => c.kin, say: ["One of our own? Against us?", "You should be standing on this side.", "You shame your own blood."] },
  { on: "notice", who: "orc", is: (c) => c.god === "Beogh", say: ["You pray to Beogh? Liar!", "Beogh will know his own. After."] },
  { on: "notice", is: (c) => c.bare, say: ["No weapon? You must want to die.", "It brought nothing but its fists!"] },
  { on: "notice", is: (c) => c.caster, say: ["Careful, that's a spellcaster!", "Don't let it finish a word!"] },
  { on: "notice", who: "high", is: (c) => c.caster, say: ["A fellow student of the art. How disappointing.", "Show me what they teach up there these days."] },
  { on: "notice", who: "plain", is: (c) => c.place === "BRANCH_VAULTS", say: ["Nobody enters the Vaults. Nobody leaves them, either.", "Halt! Not one step further.", "Sound the alarm!"] },
  { on: "notice", is: (c) => c.woken, mood: "angry", say: ["Wha... who's there?", "I was asleep!", "You woke me for this?"] },
  { on: "notice", who: "brute", is: (c) => c.woken, mood: "angry", say: ["Me was sleeping!", "Who wake me?"] },
  // You have met before.
  { on: "again", say: ["You again!", "There you are!", "Thought you could hide?", "Came back for the rest of it, did you?", "Found you."] },
  { on: "again", who: "brute", say: ["You back! Good!", "Me find you!"] },
  { on: "again", who: "high", say: ["We were interrupted.", "You returned. I had wondered whether you would."] },
  { on: "again", is: (c) => c.fled, mood: "scared", say: ["Not you again! Leave me alone!", "Please, I ran! You saw me run!"] },
  { on: "again", is: (c) => c.hp > 0.9 && c.foeHp < 0.5, say: ["You look worse than when you left.", "My wounds have closed. Yours have not."] },

  // ------------------------------------------------------------------ while you fight
  { on: "taunt", who: "plain", say: ["Give it up!", "You fight like you're asleep.", "Is that all?", "You'll not leave this floor.", "I've buried better than you."] },
  { on: "taunt", who: "rough", say: ["Hold still, will you?", "I'll have the skin off you!", "Come on then!", "Gonna make a drum out of you.", "Hit it! Hit it again!"] },
  { on: "taunt", who: "brute", say: ["Smash! Smash!", "Why you not flat yet?", "Hold still, {foe}!", "Me break you!", "Bones go crack!"] },
  { on: "taunt", who: "high", say: ["You bore me.", "Is this the best they could send?", "I have all the time in the world. You have not.", "Who taught you to fight? They are dead, I presume.", "Do try to make it interesting."] },
  { on: "taunt", who: "orc", say: ["Beogh watches!", "Blood for Beogh!", "My axe is thirsty!"] },
  { on: "taunt", who: "goblin", say: ["Bite its ankles!", "Stab it! Stab it!", "I get the shiny bits!"] },
  { on: "taunt", who: "undead", say: ["I have already died. It is your turn.", "Every blow you strike, I have felt before."] },
  { on: "taunt", who: "demon", say: ["Yes! Hate me! It sweetens the meat!", "I can taste the doubt in you."] },
  { on: "taunt", who: "cruel", say: ["Does that hurt? What about that?", "Cry for me."] },
  { on: "taunt", who: "jolly", say: ["Ha! Now this is a fight!", "At last, somebody who can fight!"] },
  { on: "taunt", who: "weary", say: ["Lie down. It is easier if you lie down.", "You could have turned back. Why didn't you?"] },
  { on: "taunt", who: "sly", say: ["That's it. A little closer.", "Drop your gold and we'll call it even."] },
  { on: "taunt", is: (c) => !!c.mine, say: ["See this {mine}? It's the last thing you'll see.", "This {mine} has killed better than you."] },
  { on: "taunt", is: (c) => !c.bare && !!c.weapon, say: ["I'll take that {weapon} from your dead hand.", "You hold that {weapon} like a farmer.", "That {weapon} will hang on my wall."] },
  { on: "taunt", is: (c) => c.bare, say: ["Fists? You came down here with fists?", "Where's your weapon, {foe}?"] },
  { on: "taunt", is: (c) => c.foeHp < 0.35, say: ["You're bleeding all over my floor.", "Nearly there. Just let go.", "Look at you. Shaking.", "One more. One more and it's down."] },
  { on: "taunt", who: "brute", is: (c) => c.foeHp < 0.35, say: ["{Foe} leaking!", "Almost dead! Almost!"] },
  { on: "taunt", is: (c) => c.hp < 0.4, say: ["I'm not done yet!", "I've had worse!", "Is that... all you've got?"] },
  { on: "taunt", is: (c) => c.mates.length >= 2, say: ["{Friend}, get behind it!", "Don't all stand there! Hit it!", "Keep it busy, {friend}!"] },
  { on: "taunt", is: (c) => c.mates.length >= 1 && c.trait === "craven", say: ["After you, {friend}!", "Go on, {friend}, I'm right behind you!"] },
  { on: "taunt", is: (c) => !!c.dead, mood: "angry", say: ["This is for {dead}!", "{Dead} was worth ten of you!", "You'll answer for {dead}!"] },
  { on: "taunt", is: (c) => c.foeHas("poison"), say: ["You're slowing down.", "That's the poison. It only gets worse."] },
  { on: "taunt", is: (c) => c.foeHas("confused"), mood: "laugh", say: ["Ha! Look at it stagger!", "I'm over here, you fool!"] },
  { on: "taunt", is: (c) => c.foeHas("berserk"), mood: "scared", say: ["It's gone mad! Keep away from it!", "Let it tire itself out!"] },
  { on: "taunt", is: (c) => c.has("poison"), mood: "disgusted", say: ["What was on that blade?", "Poison! Coward!", "My blood... it burns..."] },
  { on: "taunt", is: (c) => c.god === "Trog", say: ["Where's your Trog now?"] },
  { on: "taunt", is: (c) => !!c.god && c.god !== "Beogh", say: ["{God} can't hear you down here.", "Pray to {god}. It will not save you."] },
  { on: "taunt", is: (c) => c.foe.hasOrb, say: ["Give back the Orb!", "It will kill you before I do."] },
  { on: "taunt", who: "rough", is: (c) => c.foe.hasOrb, say: ["You'll never reach the stairs with that!", "Drop it and maybe you live!"] },
  { on: "taunt", who: "high", is: (c) => c.foe.hasOrb, say: ["We will take it back from your cold hands.", "The whole dungeon is coming for you."] },
  { on: "taunt", is: (c) => c.runes >= 3, say: ["All those runes, and still it bleeds."] },
  { on: "taunt", is: deep, say: ["How did something like you get this deep?"] },
  // It has struck you hard.
  { on: "gloat", say: ["Ha! Felt that one, didn't you?", "That's how it's done!", "There's more where that came from!", "Down you go!"] },
  { on: "gloat", who: "brute", mood: "laugh", say: ["Ha ha! Crunch!", "Good smash!"] },
  { on: "gloat", who: "high", say: ["You break so easily.", "Shall I do that again?", "That was merely a gesture."] },
  { on: "gloat", is: (c) => c.foeHp < 0.3, say: ["It's finished. Look at its eyes.", "Any last words?"] },
  { on: "missed", say: ["Too slow!", "Missed me!", "Ha! Was that meant for me?", "You're swinging at shadows."] },
  { on: "missed", who: "brute", say: ["Too slow, little {foe}!"] },
  // You have struck it hard.
  { on: "hurt", say: ["Argh! You'll pay for that!", "My arm!", "That hurt!", "Lucky shot!"], mood: "angry" },
  { on: "hurt", who: "rough", mood: "angry", say: ["Gah! You'll bleed for that!", "You little...!", "It bites!"] },
  { on: "hurt", who: "brute", mood: "angry", say: ["OW! Bad {foe}!", "That not nice!", "Me angry now!"] },
  { on: "hurt", who: "high", mood: "shocked", say: ["You drew blood. Mine.", "Impossible. You touched me.", "You will suffer for that."] },
  { on: "hurt", who: "craven", mood: "scared", say: ["I'm bleeding! I'm bleeding!", "{Friend}! Do something!"] },
  { on: "hurt", who: "undead", say: ["I need no blood. You need yours.", "Is that supposed to hurt?"] },
  { on: "hurt", who: "jolly", mood: "laugh", say: ["Oh, good hit!", "Ha! Again!"] },
  { on: "dying", mood: "scared", say: ["No... not like this...", "I can't... feel my legs...", "Somebody... help..."] },
  { on: "dying", who: "brute", mood: "sad", say: ["Me not feel good...", "Why everything spin?"] },
  { on: "dying", who: "high", mood: "shocked", say: ["This cannot be how it ends.", "Centuries... for this?"] },
  { on: "dying", who: "bold", mood: "angry", say: ["I'll take you with me!", "Come and finish it, then!"] },
  { on: "dying", is: (c) => c.mates.length > 0, mood: "scared", say: ["{Friend}! Help me!", "{Friend}, I'm hurt bad!"] },
  // Running away.
  { on: "flee", mood: "scared", say: ["I'm not dying for this!", "Retreat! Retreat!", "Run!", "I yield! I yield!"] },
  { on: "flee", who: "rough", mood: "scared", say: ["I'm off!", "It'll kill us all!", "Leg it!"] },
  { on: "flee", who: "brute", mood: "scared", say: ["Me go home now!", "Hurts! Hurts too much!"] },
  { on: "flee", who: "high", mood: "angry", say: ["We shall continue this another time.", "You have won nothing here."] },
  { on: "flee", is: (c) => c.mates.length > 0, mood: "scared", say: ["{Friend}, hold it off! I'll get help!", "Fall back, {friend}!"] },
  { on: "beg", mood: "scared", say: ["Please! Let me go!", "I've got children!", "You've won! What more do you want?", "Take my gold! Take it!", "I never saw you, I swear!"] },
  { on: "beg", who: "brute", mood: "scared", say: ["No more! Me sorry!", "Go away, {foe}! Go away!"] },
  { on: "beg", who: "sly", mood: "scared", say: ["I can show you where the treasure is!", "You need me! I know the way out!"] },
  { on: "beg", is: (c) => !!c.dead, mood: "scared", say: ["You already got {dead}! Isn't that enough?"] },
  { on: "lastwords", mood: "sad", say: ["Tell them... I stood...", "So cold...", "Not... fair...", "I can't see... the light..."] },
  { on: "lastwords", who: "orc", say: ["Beogh... take me..."] },
  { on: "lastwords", who: "brute", mood: "sad", say: ["Me... sleep now..."] },
  { on: "lastwords", who: "undead", mood: "happy", say: ["At last...", "Thank you..."] },
  { on: "lastwords", who: "high", say: ["You... have no idea... what you've done...", "By... the likes of you..."] },
  { on: "lastwords", is: (c) => c.mates.length > 0, mood: "sad", say: ["{Friend}... run...", "{Friend}... avenge me..."] },

  // ------------------------------------------------------------------ one of them has fallen
  { on: "avenge", mood: "angry", say: ["{Dead}! No!", "You killed {dead}!", "{Dead}! I'll kill you for that!", "You'll pay for {dead}!"] },
  { on: "avenge", who: "brute", mood: "angry", say: ["{Dead} broken! You break {dead}!", "{Dead} was friend!"] },
  { on: "avenge", who: "rough", mood: "angry", say: ["They got {dead}! Get 'em!", "{Dead}! Not {dead}!", "That was my cousin!"] },
  { on: "avenge", who: "high", say: ["{Dead} was always careless.", "A waste. I had taught {dead} so much.", "You will serve me in {dead}'s place. Your bones will."] },
  { on: "avenge", who: "sly cruel", say: ["More loot for me, then.", "Never liked {dead} anyway."] },
  { on: "shaken", mood: "scared", say: ["{Dead}? {Dead}!", "It just... {dead} is just... gone.", "Did you see that? Did you see what it did to {dead}?", "We're all going to die here."] },
  { on: "shaken", is: (c) => c.mates.length === 0, mood: "scared", say: ["I'm the only one left.", "All of them. It killed all of them."] },
  { on: "triumph", mood: "laugh", say: ["And stay down!", "Check the pockets.", "Is it dead? Make sure of it.", "That's the end of that."] },
  { on: "triumph", who: "brute", mood: "happy", say: ["Dinner!", "Me win! Me win!"] },
  { on: "triumph", who: "high", say: ["As foretold.", "Leave it for the rats."] },
  { on: "triumph", is: (c) => !!c.dead, mood: "sad", say: ["That was for {dead}.", "Rest now, {dead}. It's done."] },

  // ------------------------------------------------------------------ looking for you
  // ------------------------------------------------------------------ a blast of trumpets
  { on: "noise", say: ["What was that?", "Did you hear that?", "What in the depths was that?", "Where did that come from?"] },
  { on: "noise", who: "plain", say: ["Trumpets? Down here?", "Somebody sounded a horn. Find them.", "That was close. Go and look."] },
  { on: "noise", who: "rough", say: ["What's all that racket?", "Oi! What was that?", "Who's blowing a horn down here?", "That came from over there!"] },
  { on: "noise", who: "brute", say: ["What that?", "Loud! Who make loud?", "Big noise! Me go look."] },
  { on: "noise", who: "high", say: ["What was that dreadful sound?", "Someone announces themselves. How bold.", "Something stirs. Find it."] },
  { on: "noise", who: "craven", mood: "scared", say: ["What was that? Please, what was that?", "I'm not going to look. You go and look."] },
  { on: "noise", is: (c) => c.woken, mood: "shocked", say: ["What? What was that?", "Who's there? I'm awake!"] },
  { on: "noise", who: "brute", is: (c) => c.woken, mood: "angry", say: ["Who wake me?"] },
  { on: "noise", is: (c) => c.mates.length > 0, say: ["{Friend}, did you hear that?"] },
  // ------------------------------------------------------------------ the Orb of Zot
  { on: "orbTaken", mood: "shocked", say: ["No! Not the Orb!", "It's taken the Orb!", "The Orb! Sound the alarm!", "Put it back! Put it back!"] },
  { on: "orbTaken", who: "rough", mood: "angry", say: ["Oi! That's the Orb!", "Get it! Get the Orb back!"] },
  { on: "orbTaken", who: "brute", mood: "angry", say: ["It take Orb! Smash thief!", "Orb gone! Orb gone!"] },
  { on: "orbTaken", who: "high", mood: "shocked", say: ["Fool. You have no idea what you hold.", "It has been taken. Everything below will wake."] },
  { on: "orbTaken", who: "craven", mood: "scared", say: ["The Orb... we're dead. We're all dead."] },
  { on: "allyOrb", mood: "shocked", say: ["You did it. You actually did it.", "That's it. That's the Orb. Now we run.", "I can feel it from here. Let's go.", "Up. Everything up. Don't stop for anything."] },
  { on: "allyOrb", who: "rough", mood: "happy", say: ["That's the prize! Now let's get out of here!", "Never thought I'd see it. Move!"] },
  { on: "allyOrb", who: "brute", mood: "happy", say: ["Boss got Orb! Now we run!"] },
  { on: "allyMoon", mood: "scared", say: ["Gods... it's looking at us.", "Don't look at it. Don't look at it!", "It's coming closer. Why is it coming closer?", "That isn't the moon. That was never the moon.", "There's nowhere to go. There's nowhere to go!"] },
  { on: "allyMoon", who: "rough", mood: "scared", say: ["What is that? What is that thing?", "Get down! Get your head down!"] },
  { on: "allyMoon", who: "brute", mood: "scared", say: ["Sky face! Sky face coming!", "Me no want to be up here!"] },
  { on: "allyMoon", who: "high", mood: "scared", say: ["It has eyes. It has always had eyes.", "We should never have brought it up here."] },
  { on: "allyMoon", who: "craven", mood: "scared", say: ["No, no, no. Not up here. Please."] },
  { on: "allyOrb", who: "high", mood: "thoughtful", say: ["Hold it close. The whole dungeon will want it back.", "So that is what all the dead were for."] },
  { on: "quake", mood: "scared", say: ["The walls are shaking!", "What's happening?", "Something's coming up from below."] },
  { on: "quake", who: "brute", mood: "scared", say: ["Ground angry!", "Floor move!"] },
  { on: "quake", who: "high", mood: "thoughtful", say: ["The deep is waking.", "Something has been taken from below."] },
  { on: "allyQuake", mood: "scared", say: ["Keep moving. It's only getting worse.", "The whole place is coming apart!", "Don't stop. Don't look back."] },
  { on: "allyQuake", who: "brute", mood: "scared", say: ["Ground shake! Boss run!"] },
  { on: "allyQuake", who: "high", mood: "thoughtful", say: ["The dungeon wants it back. Hurry."] },
  { on: "racket", mood: "angry", say: ["Stop that noise!", "My ears!", "You'll wake the whole dungeon!"] },
  { on: "racket", who: "brute", mood: "angry", say: ["Too loud! Me smash!", "Ears hurt!"] },
  { on: "racket", who: "high", mood: "angry", say: ["Enough of that noise!", "Silence, wretch!"] },

  { on: "search", say: ["Where did it go?", "It can't have gone far.", "Come out, come out...", "I know you're in here.", "Check the corners."] },
  { on: "search", who: "brute", say: ["{Foe}? Where {foe}?", "Me smell you...", "Come out, {foe}... come out..."] },
  { on: "search", who: "high", say: ["Hiding only insults us both.", "I can hear your heart.", "There are only so many doors, little one."] },
  { on: "search", who: "gnoll", say: ["I still have the scent."] },
  { on: "search", who: "sly", say: ["Nobody's going to hurt you. Just step out where I can see you."] },
  { on: "search", is: (c) => c.mates.length > 0, say: ["Spread out, {friend}.", "{Friend}, you see anything?", "You take that side, {friend}."] },
  { on: "search", who: "craven", mood: "scared", say: ["Maybe it's gone. Please let it be gone.", "I don't like this. I don't like this at all."] },
  { on: "search", is: (c) => !!c.dead, mood: "angry", say: ["It doesn't get to walk away. Not after {dead}."] },
  { on: "lost", say: ["Nothing. I could have sworn...", "It's gone. For now.", "It'll be back. They always come back."] },
  { on: "lost", who: "rough", say: ["Lost it. Keep your blade out.", "It'll starve down here soon enough."] },
  { on: "lost", who: "brute", say: ["Me forget what me was doing.", "{Foe} gone. Me still hungry."] },
  { on: "lost", who: "high", say: ["Run, then. The dungeon will finish what I began."] },
  { on: "lost", who: "craven", mood: "happy", say: ["It's gone. Thank the gods, it's gone."] },

  // ------------------------------------------------------------------ alone
  { on: "mutter", say: ["Left at the pillar, then left again... or was it right?", "Same walls. Same walls as yesterday.", "That dripping. It never stops.", "How long since I saw the sun?"] },
  { on: "mutter", who: "rough", say: ["Boots are wet again.", "Guard this, guard that. Never a word of thanks.", "Hungry, hungry, hungry."] },
  { on: "mutter", who: "brute", say: ["One rock... two rock... many rock.", "Belly make noise.", "Me like this rock."] },
  { on: "mutter", who: "high", say: ["The third syllable is silent. How did I forget?", "A hundred years, and still the door stays shut.", "Patience. Patience."] },
  { on: "mutter", who: "undead", say: ["What was my name, again?", "There was a house. There was somebody in it."] },
  { on: "mutter", is: (c) => !!c.dead, mood: "sad", say: ["{Dead} should have been back by now.", "Miss you, {dead}. You old fool."] },
  { on: "mutter", is: (c) => c.fallen >= 4, mood: "scared", say: ["It's too quiet. Where is everybody?"] },
  { on: "mutter", is: (c) => c.place === "BRANCH_LAIR", say: ["Something is breathing in those bushes.", "Everything in this place has teeth."] },
  { on: "mutter", is: (c) => c.place === "BRANCH_SWAMP", say: ["The mud pulls at you. As if it wants you."] },
  { on: "mutter", is: (c) => c.place === "BRANCH_SHOALS", say: ["The tide took two of us last night."] },
  { on: "mutter", is: (c) => c.place === "BRANCH_CRYPT" || c.place === "BRANCH_TOMB", say: ["Don't read the inscriptions. Never read the inscriptions."] },
  { on: "dream", say: ["No... don't open it...", "Mother... is that you...", "It's on the stairs... it's on the stairs..."] },
  { on: "dream", who: "brute", say: ["Mmm... stew...", "Mmm... warm... by fire..."] },
  { on: "dream", who: "high", say: ["Yes... kneel... all of you..."] },

  // ------------------------------------------------------------------ behind a counter
  { on: "mercHail", mood: "happy", say: ["Looking for a sword arm? Mine's for hire.", "You there! Got gold? I've got time.", "Nobody should go down there alone. For a price, you won't.", "I'm {name}. Pay me, and I fight at your side.", "Easy, friend. I'm not your enemy. I could be your help.", "Another one braving the dark. Want company? It isn't free."] },
  { on: "mercHail", who: "rough", mood: "happy", say: ["Oi! Got gold? I got a blade.", "Pay up and I'm yours. Till the gold runs out."] },
  { on: "mercHail", who: "high", say: ["You seem capable. Capable people hire help.", "My services are available. At a fair price."] },
  { on: "mercHail", who: "brute", mood: "happy", say: ["You pay. Me smash for you.", "Gold for me, and me hit things for you!"] },
  { on: "mercHail", is: deep, say: ["This far down, nobody walks alone. Hire me.", "You made it this deep alone? Don't push your luck. Hire me."] },
  { on: "mercHail", is: (c) => c.foeHp < 0.4, mood: "shocked", say: ["You look half dead. You could use a hand. Mine's for sale.", "Gods, you're a mess. Let me watch your back. For a fee."] },
  { on: "mercIdle", say: ["Quiet down here. Too quiet.", "Gold is no good if nobody pays it.", "I've seen worse floors than this. Not many.", "Someone will come along. Someone always does.", "Still here. Still for hire.", "Press me twice if you mean it, friend.", "I don't bite. Not paying folk, anyway."] },
  { on: "mercOrb", mood: "angry", say: ["Is that what I think it is? No amount of gold beats that.", "Forget the pay. I'll take the Orb instead.", "Everyone down here would kill for that thing. Why not me?", "Put it down, friend. Slowly.", "That's worth more than every coin in this dungeon. Hand it over!"] },
  { on: "mercOrb", who: "rough", mood: "angry", say: ["Oi! That's the Orb! Give it here!", "Contract's off. That shiny's mine."] },
  { on: "mercOrb", who: "high", mood: "angry", say: ["I'm afraid my loyalties have just changed.", "The Orb of Zot. Do you know what that would fetch?"] },
  { on: "mercOrb", who: "brute", mood: "angry", say: ["Shiny ball! Me want shiny ball!", "Give ball. Or me smash."] },
  { on: "mercIdle", who: "rough", say: ["Waiting. Always waiting.", "Somebody better hire me soon. I'm hungry."] },
  { on: "mercIdle", who: "brute", say: ["Me bored. Want smash.", "Nobody pay. Sad."] },
  { on: "shopGreet", mood: "happy", say: ["Welcome, traveller. [Come closer|Have a look|Come into the light].", "You've nothing to fear here. I only trade.", "Good to see a living face. Come in.", "{Goods}, traveller. Fairly priced.", "I'm {name}. Put your weapon away and have a look."] },
  { on: "shopGreet", who: "rough", mood: "happy", say: ["You! Got gold? Then we're friends.", "Come on, come on. I don't bite paying folk."] },
  { on: "shopGreet", who: "high", mood: "happy", say: ["Be welcome. Few find their way to me.", "You have come far. Rest your eyes on these."] },
  { on: "shopGreet", is: (c) => c.foeHp < 0.4, mood: "shocked", say: ["You're hurt. Come in, quickly. Nothing will touch you here while I watch.", "Gods, what did that to you? Sit. Catch your breath."] },
  { on: "shopGreet", is: (c) => c.runes > 0, mood: "shocked", say: ["Is that a rune? Then the stories are true.", "I've heard of you. The {foe} with the runes."] },
  { on: "shopGreet", is: (c) => c.kin, mood: "happy", say: ["One of my own people! It's been a long time.", "A fellow {foe}, down here. It does me good to see you."] },
  { on: "shopGreet", is: deep, say: ["Nobody has come this far in a long while. Let me look at you.", "So deep, and still breathing. You'll need what I have."] },
  { on: "shopHawk", say: ["{Goods}! Have a look, traveller!", "{Ware}. {Price} gold.", "You'll find nothing better on the way down.", "It's dangerous further on. Go prepared.", "Gold is no use to the dead. Spend it while you can."] },
  { on: "shopHawk", is: (c) => c.bare && /weapon/.test(c.sells), say: ["No weapon? You won't last long like that. Come here."] },
  { on: "shopHawk", is: (c) => c.sells === "distillery", say: ["One of these may save your life down there.", "Brewed them myself. Keep them away from fire."] },
  { on: "shopHawk", is: (c) => c.sells === "book" || c.sells === "scroll", say: ["Careful. Don't read that one aloud.", "People died to bring these pages here."] },
  { on: "shopHawk", is: (c) => /antique/.test(c.sells), say: ["I can't tell you what it does. Only that it is very old.", "These came out of the deep places. I didn't ask how."] },
  { on: "shopHawk", is: (c) => c.sells === "jewellery", say: ["There's power in these stones. Can you feel it?"] },
  { on: "shopHawk", is: (c) => /armour/.test(c.sells), say: ["Good armour. It will hold when you need it to.", "Better to pay me than to bleed."] },
  { on: "shopBrowse", say: ["Take your time.", "Pick it up. Feel the weight of it.", "Ask, if you want to know something.", "May I show you this one? {Ware}."] },
  { on: "shopBrowse", is: (c) => c.foe.gold < 30, mood: "thoughtful", say: ["Your purse looks light, traveller.", "Looking costs nothing. Stay as long as you like."] },
  { on: "shopBought", mood: "happy", say: ["A fine choice.", "It's yours. Use it well.", "May it keep you alive.", "Good. I hope to see you again.", "Sold."] },
  { on: "shopPoor", mood: "thoughtful", say: ["That isn't enough gold.", "I can't let it go for less.", "Come back when you have the gold. I'll be here.", "I have to eat, too, traveller."] },
  { on: "shopDanger", mood: "scared", say: ["Not while that thing is here!", "Behind you! Look out!", "Deal with that first! Hurry!"] },
  { on: "shopRobbed", mood: "angry", say: ["Thief! Murderer!", "I welcomed you in here! Get out!", "You'll be sorry for that! No more trade, not for you!", "I've lived down here for years. You think you're the first to try?"] },
  { on: "shopWho", say: ["I'm {name}. I deal in {goods}.", "{Name}. I've traded here longer than I care to remember."] },
  { on: "shopThanks", mood: "happy", say: ["Safe travels.", "Come back alive.", "And thank you. Watch yourself out there."] },
  { on: "shopThreat", mood: "scared", say: ["Put that down. There's no need for it.", "Please. I only trade here.", "Think well before you do that. I know how to defend myself."] },
  { on: "shopHaggle", mood: "thoughtful", say: ["The price is the price.", "I paid for it in blood. I can't go lower.", "{Ware}. {Price} gold. Not one coin less."] },
  { on: "shopOther", say: ["Is that so?", "You hear many things down here.", "I keep out of such matters. It's why I'm still alive.", "I only sell {goods}. I can't help you with that."] },

  // ------------------------------------------------------------------ on your side
  { on: "allyIdle", say: ["Where to next?", "I'm with you.", "Do you hear that? No? Good.", "Lead on.", "Watch where you step. I don't trust this floor."] },
  { on: "allyIdle", who: "rough", say: ["When do we eat?", "Anything to loot round here?", "Better than rotting in a hole, this."] },
  { on: "allyIdle", who: "brute", say: ["Who me smash next?", "You good boss.", "Me stay close to boss."] },
  { on: "allyIdle", who: "high", say: ["I trust you have a plan.", "I have walked worse halls in worse company."] },
  { on: "allyIdle", who: "orc", is: (c) => c.god === "Beogh", say: ["Beogh walks with you, Messiah.", "We'd follow you into the pits, Messiah."] },
  { on: "allyIdle", is: (c) => c.foeHp < 0.5, mood: "sad", say: ["You should rest. You look terrible.", "Sit down a moment before you fall down."] },
  { on: "allyIdle", is: (c) => c.hp < 0.5, mood: "sad", say: ["Can we stop for a moment? I'm hurt.", "I can walk. Don't wait for me."] },
  { on: "allyIdle", is: (c) => c.foe.hasOrb, mood: "shocked", say: ["Is that... the Orb? Then they're all coming. We have to run."] },
  { on: "allyIdle", is: deep, say: ["I've never been this deep before.", "It gets colder the further down we go."] },
  { on: "allyIdle", is: (c) => c.place === "BRANCH_TEMPLE", say: ["So many gods. I feel them watching."] },
  { on: "allyFight", say: ["I've got this one!", "Together!", "Watch your back!", "For us!"] },
  { on: "allyFight", who: "brute", say: ["Me smash for you!", "Yes! Smash time!"] },
  { on: "allyFight", who: "rough", say: ["Let's have 'em!", "That one's mine!"] },
  { on: "allyFight", who: "high", say: ["Stand behind me.", "Allow me."] },
  { on: "allyFight", is: (c) => c.enemies >= 3, mood: "scared", say: ["There's {enemies} of them!", "Back to back! There are too many!"] },
  { on: "allyWorry", mood: "scared", say: ["You're bleeding! Get back!", "Drink something! Quickly!", "Run! I'll hold them!", "Stay with me!"] },
  { on: "allyWorry", who: "brute", mood: "scared", say: ["Boss leaking! Boss go behind me!"] },
  { on: "allyWorry", who: "high", mood: "scared", say: ["Withdraw. Now. I will hold them."] },
  { on: "allyHurt", mood: "scared", say: ["I could use some help here!", "I'm hurt!", "I can't hold much longer!"] },
  { on: "allyHurt", who: "brute", mood: "sad", say: ["Ow. Boss? Ow."] },
  { on: "allyCheer", mood: "happy", say: ["Got it!", "Nicely done!", "One less.", "We make a good team."] },
  { on: "allyCheer", who: "brute", mood: "happy", say: ["Me got it!", "We best!"] },
  { on: "allyCheer", who: "high", say: ["Adequate.", "Clean work."] },
  { on: "allyCheer", who: "rough", mood: "laugh", say: ["Ha! Did you see its face?", "That'll teach 'em!"] },
  { on: "allyMourn", mood: "sad", say: ["{Dead}! No!", "We lost {dead}.", "{Dead} deserved better than this."] },
  { on: "mateThanks", mood: "happy", say: ["Thank you. I'll put it to good use.", "For me? I won't forget this.", "This will keep me alive a while longer."] },
  { on: "mateThanks", who: "brute", mood: "happy", say: ["For me? Boss kind.", "Me like! Me use!"] },
  { on: "mateThanks", who: "high", say: ["A worthy gift. You have my thanks."] },
  { on: "mateBuy", say: ["A fair price. I'll take it.", "This should help us further down.", "Gold is no use to the dead."] },
  { on: "mateBuy", who: "brute", say: ["Me buy this one!", "Shiny for shiny. Good."] },
  { on: "mateBuy", who: "high", say: ["It will serve."] },
  { on: "matePray", mood: "thoughtful", say: ["Hear me. From now on I am yours.", "I'll need all the help I can get down here.", "I have walked alone long enough."] },
  { on: "matePray", who: "brute", mood: "thoughtful", say: ["God strong. Me strong too now."] },
  { on: "matePray", who: "high", mood: "thoughtful", say: ["I pledge myself. Let it be witnessed."] },
  { on: "mateKneel", mood: "thoughtful", say: ["Give me a moment to pray.", "Watch over us."] },
  { on: "mateKneel", who: "brute", mood: "thoughtful", say: ["Me pray now. Quiet."] },
  { on: "mateChest", say: ["Let's see what's inside.", "Stand back. I'll open it."] },
  { on: "mateChest", who: "brute", say: ["Me open box!"] },
  { on: "mateGear", say: ["This is better than what I had.", "Nobody wants this? Then I'll take it."] },
  { on: "mateGear", who: "brute", say: ["Good thing. Me keep."] },
  { on: "mateDrink", say: ["Cold. And clean enough.", "I haven't had fresh water in days."] },
  { on: "mateDrink", who: "brute", say: ["Water good."] },

  // ------------------------------------------------------------------ you say something
  { on: "whosThere", mood: "shocked", say: ["Who said that?", "Did you hear that?", "Hello? Is somebody there?"] },
  { on: "whosThere", who: "brute", mood: "shocked", say: ["Wall talking?"] },
  { on: "reGreet", say: ["There's nothing to say. Draw.", "Save your breath.", "How polite. It won't help."] },
  { on: "reGreet", who: "brute", mood: "happy", say: ["Hello, food!", "Food talks!"] },
  { on: "reGreet", who: "high", say: ["It greets me. How quaint.", "You have manners. I will make it quick."] },
  { on: "reGreet", who: "rough", say: ["It talks! Shut it up!", "Don't listen to it! Get it!"] },
  { on: "reThreat", mood: "laugh", say: ["Ha! You and what army?", "Big words.", "Say that again when I'm standing on you."] },
  { on: "reThreat", is: (c) => c.much || c.hp < 0.4, mood: "scared", say: ["I... I'm not afraid of you!", "You wouldn't. Would you?"] },
  { on: "reThreat", who: "brute", mood: "angry", say: ["No! Me kill YOU!", "Me not scared of you!"] },
  { on: "reThreat", who: "high", say: ["I have been threatened by gods.", "They are still here. I keep their skulls."] },
  { on: "reMercy", say: ["Mercy? Down here?", "Too late for that.", "You should have thought of that before the stairs."] },
  { on: "reMercy", who: "brute", say: ["Mercy? Me not know mercy."] },
  { on: "reMercy", who: "cruel", mood: "laugh", say: ["Oh, beg some more. I like it."] },
  { on: "reMercy", who: "high", say: ["I could spare you. I simply don't care to."] },
  { on: "reMercy", is: (c) => !!c.dead, mood: "angry", say: ["Did {dead} ask for mercy? Did you listen?"] },
  { on: "reMercy", is: (c) => c.hp < 0.35, mood: "scared", say: ["Yes... yes, enough. Lower your weapon. Please."] },
  { on: "reWho", say: ["I'm {name}. Remember who killed you.", "{Name}. That's all you need to know."] },
  { on: "reWho", who: "brute", say: ["Me {name}! Me strong!"] },
  { on: "reWho", who: "high", say: ["You may call me {name}, for as long as you can call anything."] },
  { on: "reWho", who: "undead", say: ["I was called {name}, when I was still called."] },
  { on: "reWhere", say: ["The way out? You're looking at it.", "Down. All the way down. Keep going.", "You'll never see the stairs again."] },
  { on: "reWhere", who: "sly", say: ["The stairs? {Wrongway}. Trust me."] },
  { on: "reWhere", who: "brute", say: ["You in cave. Cave is here."] },
  { on: "reThanks", say: ["Don't thank me yet.", "For what?"] },
  { on: "reSorry", say: ["Sorry doesn't mend bones.", "You will be."] },
  { on: "reSorry", is: (c) => !!c.dead, mood: "angry", say: ["Tell that to {dead}."] },
  { on: "reLaugh", mood: "angry", say: ["What's so funny?", "Laugh while you still have teeth."] },
  { on: "reOther", say: ["Less talking.", "Nobody cares, {foe}.", "Are you still talking?", "Don't let it distract you!"] },
  { on: "reOther", who: "brute", say: ["Too many words!", "Me not understand. Me smash."] },
  { on: "reOther", who: "high", say: ["Your words mean nothing here.", "Be silent, and die with some dignity."] },
  { on: "reOther", who: "jolly", mood: "laugh", say: ["Ha! I like this one. Shame."] },
  { on: "allyReGreet", mood: "happy", say: ["Hello yourself.", "Good to see you too.", "Still here. Still alive."] },
  { on: "allyReGreet", who: "brute", mood: "happy", say: ["Hello, boss!"] },
  { on: "allyReWhere", mood: "thoughtful", say: ["{Way}", "Let me think. {Way}"] },
  { on: "allyReThanks", mood: "happy", say: ["Any time.", "You'd do the same for me.", "Don't mention it."] },
  { on: "allyReOrder", say: ["On it!", "Right behind you.", "As you say."] },
  { on: "allyReOrder", who: "brute", say: ["Okay, boss!", "Me do!"] },
  { on: "allyReOther", mood: "thoughtful", say: ["If you say so.", "I was just thinking the same.", "Is that wise?"] },
  { on: "allyReOther", who: "brute", say: ["Boss smart.", "Me trust boss."] },

  // ------------------------------------------------------------------ somebody reads a scroll or drinks a potion in front of them
  { on: "seeRead", who: "plain", say: ["Stop it reading!", "Don't let it finish that scroll!", "What's on that paper?", "Magic words won't save you."] },
  { on: "seeRead", who: "rough", say: ["Oi! Grab that scroll!", "It's reading! Get it!", "Paper won't help you, {foe}."] },
  { on: "seeRead", who: "brute", say: ["Paper! Me eat paper!", "Little marks no help you."] },
  { on: "seeRead", who: "high", say: ["A scroll? You must be desperate.", "Read all you like. It changes nothing."] },
  { on: "seeRead", who: "goblin", say: ["Scroll! I want that scroll!"] },
  { on: "seeRead", who: "undead", say: ["Words on paper. I wrote such things, once."] },
  { on: "seeDrink", who: "plain", say: ["It's drinking something!", "Drink up. It won't save you.", "What was in that bottle?"] },
  { on: "seeDrink", who: "rough", say: ["Knock the bottle out of its hand!", "Oi! Share that!", "Drink up, {foe}. Last one you'll get."] },
  { on: "seeDrink", who: "brute", say: ["Me thirsty too!", "Drink not save you!"] },
  { on: "seeDrink", who: "high", say: ["Potions. Always potions.", "Drink. I will wait."] },
  { on: "seeDrink", who: "goblin", say: ["Was that the good stuff? Give us some!"] },
  { on: "seeDrink", who: "undead", say: ["Thirst. I remember thirst."] },
  { on: "allySeeRead", say: ["What did that one do?", "Careful with those.", "Let's hope you read it right."] },
  { on: "allySeeRead", who: "brute", say: ["Paper do magic?"] },
  { on: "allySeeDrink", say: ["Better?", "Easy. Don't drink the lot.", "Hope that was the right bottle."] },
  { on: "allySeeDrink", who: "brute", say: ["Me want some."] },

  // ------------------------------------------------------------------ rumours: what they've heard about this floor, and the dungeon
  // A puzzle room on this floor.
  { on: "rumor", is: (c) => c.here.has("weights"), say: ["There's a door near here with scales carved on it. Nobody I know has got it open."] },
  { on: "rumor", who: "rough", is: (c) => c.here.has("weights"), say: ["Door round here with scales on it. Hungry-looking thing."] },
  { on: "rumor", is: (c) => c.here.has("silence"), say: ["There's a door on this floor nobody's opened. Folk say it's listening."] },
  { on: "rumor", who: "rough", is: (c) => c.here.has("silence"), say: ["Door round here gives me the creeps. Like it's listening."] },
  { on: "rumor", is: (c) => c.here.has("darkness"), say: ["There's a door on this floor with nothing written on it. Or so it looks."] },
  { on: "rumor", who: "high", is: (c) => c.here.has("darkness"), say: ["There is a door on this floor that keeps what it has to say to itself."] },
  { on: "rumor", is: (c) => c.here.has("mirrors"), say: ["There are mirrors set in the walls on this floor. Strange place for them."] },
  { on: "rumor", who: "high", is: (c) => c.here.has("mirrors"), say: ["Someone set mirrors in the walls here. I do not care to guess why."] },
  { on: "rumor", is: (c) => c.here.has("offering"), say: ["There's an old altar on this floor. It looks hungry, if an altar can."] },
  { on: "rumor", who: "rough", is: (c) => c.here.has("offering"), say: ["Altar round here. Nobody's left anything on it in years."] },
  { on: "rumor", is: (c) => c.here.has("echoes"), say: ["There are bells on this floor. They ring by themselves, sometimes."] },
  { on: "rumor", who: "high", is: (c) => c.here.has("echoes"), say: ["The bells on this floor sing now and then, to no one."] },
  { on: "rumor", is: (c) => c.here.has("twolevers"), say: ["There are levers on this floor, rusted stiff. Some door they belong to, I suppose."] },
  { on: "rumor", who: "rough", is: (c) => c.here.has("twolevers"), say: ["Levers round here. Nobody knows what they're for."] },
  { on: "rumor", is: (c) => c.here.has("sundial"), say: ["There's a room on this floor where daylight gets in. Daylight! Down here."] },
  { on: "rumor", is: (c) => c.here.has("liars"), say: ["There are statues on this floor that talk. I didn't stay to listen."] },
  { on: "rumor", who: "high", is: (c) => c.here.has("liars"), say: ["The statues on this floor speak, when they think somebody is listening."] },
  { on: "rumor", is: (c) => c.here.has("drowned"), say: ["There's a flooded room on this floor. Something glints under the water."] },
  { on: "rumor", who: "rough", is: (c) => c.here.has("drowned"), say: ["Room full of water round here. Can't see the bottom."] },
  { on: "rumor", is: (c) => c.here.has("observatory"), say: ["There's an old observatory on this floor. Sealed up tight."] },
  // Something that happened here.
  { on: "rumor", is: (c) => c.here.has("rope"), say: ["Somebody tried to climb down the outside of this floor. Off a balcony, on a rope.", "There's a rope off one of the ledges here. I wouldn't trust it."] },
  { on: "rumor", is: (c) => c.here.has("ledge"), say: ["There's one sat out on a ledge on this floor. Waiting for rescue, still."] },
  { on: "rumor", is: (c) => c.here.has("laststand"), say: ["A whole band made their last stand somewhere on this floor. It didn't end well."] },
  { on: "rumor", is: (c) => c.here.has("camp"), say: ["Somebody camped near here. The fire's long cold."] },
  { on: "rumor", is: (c) => c.here.has("kitchen"), say: ["Goblins keep a kitchen on this floor. Don't ask what's in the pot."] },
  { on: "rumor", who: "goblin", is: (c) => c.here.has("kitchen"), say: ["Smell that? Stew. Don't ask what's in it."] },
  { on: "rumor", is: (c) => c.here.has("barred"), say: ["There's a door barred from the inside on this floor. Something out here wanted in. Badly."] },
  { on: "rumor", is: (c) => c.here.has("library"), say: ["There's a library here that went under. Pages everywhere, still wet."] },
  { on: "rumor", is: (c) => c.here.has("statues"), say: ["There's a garden of statues on this floor. Some of them look surprised."] },
  { on: "rumor", is: (c) => c.here.has("chalk"), say: ["Someone drew on the walls here in chalk. Little pictures. A child's, almost."] },
  { on: "rumor", is: (c) => c.here.has("tavern"), say: ["There's an old tavern down here, believe it or not. Nobody's poured a drink in years."] },
  { on: "rumor", who: "rough", is: (c) => c.here.has("tavern"), say: ["There's a tavern on this floor! Dry as a bone, mind."] },
  { on: "rumor", is: (c) => c.here.has("barrier"), say: ["There's a wall of force on this floor, and something behind it knocks back."] },
  { on: "rumor", is: (c) => c.here.has("piles"), say: ["Heaps of gear on this floor. Whoever owned it isn't coming back for it."] },
  { on: "rumor", is: (c) => c.here.has("warren"), say: ["Goblins have had this floor for years. You can tell by the smell.", "Mind where you step. They don't clean up after themselves here."] },
  { on: "rumor", who: "goblin", is: (c) => c.here.has("warren"), say: ["This is our floor! We bit the doors and everything.", "Best warren in the whole dungeon, this."] },
  { on: "rumor", is: (c) => c.here.has("cellar"), say: ["The water comes up a little more every night.", "Somebody kept wine down here once. Now it keeps frogs."] },
  { on: "rumor", is: (c) => c.here.has("garrison"), say: ["There were soldiers on this floor. Nobody relieved them.", "Still got their colours up. Who for, I wonder."] },
  { on: "rumor", is: (c) => c.here.has("chapel"), say: ["People used to pray on this floor. Nobody says to what.", "The candles here are never out. I've never seen who lights them."] },
  { on: "rumor", is: (c) => c.here.has("mine"), say: ["They dug too quickly here. Then they stopped digging.", "Listen to those timbers. I wouldn't sneeze."] },
  { on: "rumor", is: (c) => c.here.has("colossus"), say: ["There's a face on this floor as big as a house. I don't like the way it looks at you."] },
  { on: "rumor", is: (c) => c.here.has("titan"), say: ["Something enormous died on this floor. It was chained up first."] },
  { on: "rumor", is: (c) => c.here.has("chasm"), say: ["The floor's gone in one place. There are lights down there. Moving ones.", "Dropped a stone down that hole. Still waiting."] },
  { on: "rumor", is: (c) => c.here.has("expedition"), say: ["A company came down with rope and lanterns. Twelve of them, I heard. Or thirteen.", "Somebody camped on this floor. They set the table for one more than they were."] },
  { on: "rumor", who: "rough", is: (c) => c.here.has("expedition"), say: ["There's a camp on this floor. I counted the beds. Then I counted them again."] },
  { on: "rumor", is: (c) => c.here.has("dread"), mood: "scared", say: ["Keep your voice down. You know who's on this floor.", "Something dragged two of ours off. We don't go that way any more.", "Have you seen the claw marks? No? Don't look."] },
  { on: "rumor", who: "rough", is: (c) => c.here.has("dread"), mood: "scared", say: ["It's not the adventurers I'm worried about. Not on this floor.", "If it comes this way, I was never here."] },
  { on: "rumor", who: "goblin kobold", is: (c) => c.here.has("dread"), mood: "scared", say: ["The big one's awake. Walk quietly. Quieter!"] },
  { on: "rumor", is: (c) => c.here.has("shrine"), say: ["There's a little shrine on this floor. Nobody tends it any more."] },
  // A mystery that runs through the dungeon, with a piece of it here.
  { on: "rumor", is: (c) => c.here.has("mappiece"), say: ["They say the Cartographer came through this floor once. Lost something."] },
  { on: "rumor", is: (c) => c.here.has("journal"), say: ["Somebody lost their journal down here. Bits of it, anyway."] },
  { on: "rumor", is: (c) => c.here.has("bigbell"), say: ["There's a great bell hanging somewhere on this floor. Never heard it ring."] },
  { on: "rumor", is: (c) => c.here.has("tablet"), say: ["There's a carved tablet somewhere here. Old words, about old things."] },
  { on: "rumor", is: (c) => c.here.has("stars"), say: ["Someone painted the sky on a ceiling here. Strange thing to do, underground."] },
  // Anywhere.
  { on: "rumor", who: "plain high", say: ["They say a cartographer mapped this whole place. Never saw the map myself.", "An adventurer came down not long ago. Never came back up.", "There are great bells in this place. Nobody knows who hung them.", "People painted stars down here, so they'd remember what the sky looked like.", "Some doors down here have no keyhole at all."] },
  { on: "rumor", who: "rough", say: ["Heard some mapmaker had treasure. Heard a lot of things.", "There's bells down here. Big ones. Nobody rings 'em."] },
  { on: "rumor", who: "brute", say: ["Big bell somewhere. Me see it once."] },

  // ------------------------------------------------------------------ the weather, blowing in from outside
  { on: "weather", is: (c) => c.weather === "rain", say: ["Rain? Down here? There must be a way out to the sky nearby.", "Hear that? Rain. I'd almost forgotten the sound."] },
  { on: "weather", who: "high", is: (c) => c.weather === "rain", say: ["Even the sky weeps for this place."] },
  { on: "weather", who: "brute", is: (c) => c.weather === "rain", say: ["Water fall from sky. Me hate it."] },
  { on: "weather", is: (c) => c.weather === "storm", say: ["That's thunder. Somewhere above us there's a storm.", "Listen to that wind."] },
  { on: "weather", who: "rough", is: (c) => c.weather === "storm", say: ["Storm's coming in. Stay off the ledges."] },
  { on: "weather", is: (c) => c.weather === "snow", say: ["Snow, blowing in from outside. Feel how cold it's got.", "Snow. It's quiet when it snows."] },
  { on: "weather", who: "high", is: (c) => c.weather === "snow", say: ["Snow. How it hushes everything."] },
  // ------------------------------------------------------------------ walking the rounds
  { on: "mutter", who: "plain", is: (c) => c.rounds, say: ["Once more round, and then I sit down."] },
  { on: "mutter", who: "rough", is: (c) => c.rounds, say: ["Walk here, walk there. Never a word of thanks."] },
  { on: "mutter", who: "high", is: (c) => c.rounds, say: ["Nothing stirs. Nothing ever stirs."] },
  { on: "mutter", who: "brute", is: (c) => c.rounds, say: ["Left foot. Other foot. Left foot."] },
  { on: "rise", who: "plain", say: ["Come on. Time to walk the rounds.", "That's enough sitting about."] },
  { on: "rise", who: "rough", say: ["Right. On your feet. Our turn.", "Up, you lot. Boss wants us walking."] },
  { on: "rise", who: "high", say: ["Rise. The halls want watching."] },
  { on: "rise", who: "brute", say: ["Up. We walk now."] },
  { on: "settle", who: "plain", say: ["A fire. At last. Five minutes."] },
  { on: "settle", who: "rough", say: ["Budge up. My toes are ice."] },
  { on: "settle", who: "high", say: ["A moment's warmth. No more."] },
  { on: "settle", who: "brute", say: ["Fire! Warm bottom."] },
  // ------------------------------------------------------------------ when words come to blows
  { on: "yield", who: "plain", mood: "sad", say: ["Enough! Enough. You win.", "Stop! I take it back."] },
  { on: "yield", who: "rough", mood: "scared", say: ["All right! All right. Have it.", "Ow! Not the face!"] },
  { on: "yield", who: "high", say: ["Very well. You have made your point."] },
  { on: "yield", who: "brute", mood: "sad", say: ["Ow. Me stop. You win."] },
  { on: "crow", who: "plain", say: ["Right. Let's not do that again."] },
  { on: "crow", who: "rough", say: ["That's what I thought."] },
  { on: "crow", who: "high", say: ["Let that be the end of it."] },
  { on: "crow", who: "brute", say: ["Me win. Now we friends again."] },
  { on: "onlook", who: "plain", mood: "angry", say: ["Stop it, both of you!"] },
  { on: "onlook", who: "rough", mood: "happy", say: ["Ooh, a fight! A fight!"] },
  { on: "onlook", who: "high", mood: "disgusted", say: ["Children. Please."] },
  { on: "onlook", who: "brute", mood: "happy", say: ["Fight! Fight! Me watch."] },
  { on: "drop", who: "plain rough", say: ["Fine. Forget it. It's not worth it."] },
  { on: "drop", who: "high", say: ["This is beneath us both."] },
  { on: "drop", who: "brute", say: ["Me forget why me angry."] },
  { on: "weather", is: (c) => c.weather === "fog", say: ["Mist is coming in from outside. Stay close.", "Can't see a thing in this fog."] },
  { on: "weather", say: ["The weather's turned, out there."] },
  { on: "moon", say: ["Don't look at the moon too long. I swear it looks back.", "That moon has a face tonight. I don't like it.", "Is it me, or did the moon just move?", "I've never seen the moon look like that.", "Keep away from the windows. The moon's watching."], mood: "scared" },
  { on: "moon", who: "high", say: ["The moon watches. It always has. Tonight it doesn't trouble to hide it.", "Do not meet its eye."], mood: "thoughtful" },
  { on: "moon", who: "rough", say: ["Keep your head down. Moon's out, and it's watching.", "Something wrong with that moon. Don't look at it."], mood: "scared" },
  { on: "moon", who: "brute", say: ["Moon got face. Moon staring. Me no like.", "Moon look at me again."], mood: "scared" },
  { on: "vista", say: ["Smell that? Fresh air. I'd forgotten what it was like.", "Look how far you can see from up here. Mountains all the way to the edge of the world.", "All that sky. Makes the dungeon feel like a bad dream.", "Breathe it in. Real air, not that cellar stink.", "You could walk for a year out there and never come to the end of it."], mood: "happy" },
  { on: "vista", who: "high", say: ["The world goes on out there, whatever happens in here.", "So much light. I had forgotten how it stings the eyes."], mood: "thoughtful" },
  { on: "vista", who: "rough", say: ["Fresh air! Makes me want to stop fighting. Almost.", "Big out there. Too big. Give me a tunnel any day."] },
  { on: "vista", who: "brute", say: ["Sky big. Me small.", "Air taste good up here."] },
  { on: "dusk", say: ["Look at that light. Almost makes you forget where we are.", "Quiet out there. Let's stand here a moment.", "The bats are out. They always come out about now.", "The sky's on fire. Beautiful, in its way.", "Hard to tell if the sun's going down or coming up, from in here."], mood: "thoughtful" },
  { on: "dusk", who: "high", say: ["The hour between. I have always loved it.", "Even this place is beautiful, at this hour."], mood: "thoughtful" },
  { on: "dusk", who: "rough", say: ["Pretty, that. Don't tell anybody I said so.", "Light's going. Better find a corner to sleep in."] },
  { on: "dusk", who: "brute", say: ["Sky orange. Me like orange.", "Sun go to sleep. Me too, soon."] },
  { on: "weather", who: "brute", say: ["Sky angry. Hear it?"] },
];

/** What two of them talk about while they think they are alone. They take turns; `is` and `who` are about the first. */
export interface Topic { who?: string; is?: (a: Ctx, b: Ctx) => boolean; turns: string[][]; /** How each turn is said, if the words alone don't tell. */ moods?: Mood[] }

export const TOPICS: Topic[] = [
  { turns: [["Quiet today.", "Nothing. All day, nothing."], ["Don't say that. Whenever somebody says that...", "Quiet is good. I like quiet."], ["You worry too much, {you}.", "I'd give a tooth for something to happen."], ["One of us has to.", "Careful what you wish for."]] },
  { turns: [["{You}, do you ever wonder what's up there?", "What do you think the sky looks like?"], ["Up where?", "I saw it once. It was too big."], ["Up the stairs. All the way up.", "How can a thing be too big?"], ["More things that want to kill us, I'd think.", "No ceiling. I didn't care for it."]] },
  { turns: [["Did you take my whetstone, {you}?", "Somebody's been at my things again."], ["I never touched it.", "Why does everybody always look at me?"], ["It was here this morning.", "Because it's always you."], ["There is no morning down here.", "That was one time!"]] },
  { turns: [["How long have we been standing here?", "When does our watch end?"], ["Since before the last one came through.", "Nobody ever told me. I just stand here."], ["Which last one?", "You never asked?"], ["The one who screamed all night.", "I was afraid of the answer."]] },
  { turns: [["They say there's a {foe} on this floor.", "Have you heard? A {foe} came down the stairs."], ["They always say that.", "Alone? Nobody comes alone."], ["This one's different, they say. Doesn't stop.", "This one did. Walked right in."], ["Then I hope it finds you first, {you}.", "Then keep your voice down."]] },
  { is: (a) => !!a.dead, turns: [["Where's {dead}?", "Have you seen {dead}?"], ["Went to look at a noise.", "Not since the shouting."], ["When was that?", "What shouting?"], ["A while ago now.", "Best not to think about it."]] },
  { is: (a) => !!a.dead, turns: [["I found {dead}. What's left of {dead}.", "{Dead} is dead, {you}."], ["No. Who did it?", "Dead? We shared a fire only yesterday."], ["A {foe}, by the footprints. With a {weapon}.", "Somebody's on this floor. And good at it."], ["Then we stay together. Agreed?", "I'm not sleeping tonight."]] },
  { is: (a) => a.fallen >= 4, turns: [["{Fallen}. I counted. {Fallen} of ours since the last bell.", "There used to be more of us."], ["Maybe they deserted.", "Stop counting, {you}. It doesn't help."], ["They left their boots. Nobody leaves their boots.", "I can't stop. {Dead} was number {fallen}."], ["Let's move somewhere with one door.", "Listen. Did you hear that?"]] },
  { is: (a) => a.much, turns: [["Is it true what they say about that {foe}?", "They say it can't be killed."], ["All of it. And worse.", "Everything can be killed."], ["What do we do if it comes here?", "That's what {dead} said."], ["I know what I'm doing. I'm running.", "Nobody runs alone. Promise me that."]] },
  { is: (a) => a.runes > 0, turns: [["It has a rune, that {foe}. Took it right from under them.", "One of the runes is gone."], ["Which fool was guarding it?", "Gone? They don't go. They're runes."], ["A dead one.", "Somebody carried it off."], ["Then it'll be wanting the next one.", "That's bad. That's very bad."]] },
  // Rough folk
  { who: "rough", turns: [["What's in the pot?", "I smelled stew."], ["Rat.", "You don't want to know."], ["Again?", "Tell me. I haven't eaten in two days."], ["Be glad. Tomorrow there may be none.", "Then eat, and don't ask."]] },
  { who: "rough", turns: [["Go on. Double or nothing.", "Three sixes. Pay up, {you}."], ["Those are your dice, {you}. I've seen your dice.", "Nobody rolls three sixes three times."], ["You calling me a cheat?", "It's called skill."], ["I'm calling your dice cheats.", "Then you won't mind if I hold the dice."]] },
  { who: "rough", turns: [["Boss says we're to stay awake.", "Did the boss say anything about pay?"], ["Boss says a lot of things, lying in bed.", "Said we'd get paid when the Orb's safe."], ["You tell the boss that.", "The Orb's always safe. That's the point of it."], ["I like my head where it is.", "Then why does nobody sleep?"]] },
  { who: "goblin kobold", turns: [["If I find a wand, I'm going to be king.", "When I'm big, I'll be an ogre."], ["King of what?", "That's not how it works."], ["King of you, for a start.", "You don't know. Nobody's tried hard enough."], ["I'd like to see the wand first.", "Ogres are born big, fool."]] },
  { who: "orc", turns: [["Did you pray today, {you}?", "The priest says Beogh is angry."], ["Twice. Nothing happened.", "Beogh is always angry. That's what I like about him."], ["Nothing happening is how you know it worked.", "Angry at us, he means."], ["Then he must love this place.", "Then let's find him a head to look at."]] },
  // Slow ones
  { who: "brute", turns: [["{You}.", "{You}! {You}!"], ["What?", "Me right here."], ["Me had thought.", "Why rock not taste good?"], ["Was it good?", "Rock is for throwing."]] },
  { who: "brute", turns: [["You step on my foot.", "That my club."], ["Which foot?", "No. This my club. That your club."], ["This one. No. This one.", "They look same."], ["You have too many foot.", "Then why you shout?"]] },
  { who: "brute", turns: [["Little things come today?", "Me hungry, {you}."], ["Maybe. Me listen for squeaking.", "You always hungry."], ["Last one squeak a lot.", "You also always hungry."], ["Last one was good.", "We same! Good friend."]] },
  // The refined
  { who: "high", turns: [["You are late, {you}.", "I finished the translation, {you}."], ["Time is a habit of the living.", "And? What does it say?"], ["It is also a habit of mine.", "That the door was never meant to keep us out."], ["Then you have my sympathy.", "Burn it. Tell no one."]] },
  { who: "high", turns: [["Do you feel it? Something moves on the stairs.", "The wards trembled an hour ago."], ["A rat.", "They are old. They tremble at nothing."], ["Rats do not carry steel.", "This had a rhythm. Like footsteps."], ["Then we shall have a guest.", "Then wake the others. Quietly."]] },
  { who: "elf", turns: [["Who is teaching the young ones now?", "We lost another apprentice to the fire."], ["Whoever is left.", "Was the spell finished?"], ["Standards have fallen.", "Almost. A single word was wrong."], ["So have our numbers.", "Then teach the next one that word first."]] },
  { who: "undead", turns: [["Do you remember being warm?", "How did you die, {you}?"], ["No. Do you?", "Badly. And you?"], ["There was a fire. And a dog, I think.", "I don't recall. Somebody was shouting my name."], ["I should have liked a dog.", "Perhaps they still are."]] },
  { who: "demon", turns: [["How many did you get this week, {you}?", "I had a saint once, you know."], ["Two. One of them still prays.", "Did he break?"], ["To whom?", "On the ninth night. Beautifully."], ["He has forgotten. That is the best part.", "They always think that somebody will come."]] },
  { who: "plain", turns: [["I'm going back up, {you}. I mean it this time.", "Do you still have family above ground?"], ["You said that last winter.", "A sister. If she still lives."], ["This time I know the way.", "Does she know that you're here?"], ["So did the others. None of them came back.", "I hope she thinks I'm dead."]] },
  // Places
  { is: (a) => a.place === "BRANCH_LAIR", turns: [["Don't feed them, {you}.", "Something big went by last night."], ["It was looking at me.", "How big?"], ["It's always looking at you. You're food.", "The ground shook."], ["Then why hasn't it pounced?", "Then I didn't see it and neither did you."]] },
  { is: (a) => a.place === "BRANCH_VAULTS", turns: [["Did you lock it?", "Who's there? Speak!"], ["I thought you locked it.", "It's me. Lower the crossbow."], ["{You}. Did anybody lock it?", "You were gone too long."], ["Go and look. I'll stay by the lamp.", "There was something at the far door. It's gone now."]] },
  { is: (a) => a.place === "BRANCH_ORC", turns: [["Hit gold yet?", "My pick's blunt again."], ["Only bones.", "Then use your hands. The priest wants gold by nightfall."], ["Ours?", "The priest can dig it himself."], ["Too big to be ours.", "Quiet! You want him to hear that?"]] },
  { is: (a) => a.place === "BRANCH_SHOALS", turns: [["Tide's turning.", "There's sand in my food again."], ["Tide's always turning. That's what it does.", "Be glad that there's food."], ["One day it won't come back.", "We should have stayed in the swamp."], ["Then we'll see what lies at the bottom.", "Nobody who stayed in the swamp is alive."]] },
  { is: (a) => a.depth <= 4, turns: [["They always come in through the front door.", "Another one at the entrance this morning."], ["There's only the one door.", "How far did it get?"], ["And none of them ever goes out by it.", "As far as the jellies."], ["What do they want here? What's worth that?", "They never look down, do they?"]] },
  // Walking the rounds
  { is: (a) => a.rounds, turns: [["How many times round is that?", "Check that corner."], ["I stopped counting at forty.", "I checked it last time round."], ["Do you ever see anything?", "Things move."], ["Only you. Walking ahead of me.", "Not that corner. That corner's my friend."]] },
  { who: "rough", is: (a) => a.rounds, turns: [["My feet are killing me.", "Who put us on patrol?"], ["Something's got to.", "I did. You were snoring."], ["When do we get to sit down?", "I'd rather snore."], ["When you find us a fire.", "I know. The whole floor knows."]] },
  { who: "high", is: (a) => a.rounds, turns: [["The same halls. The same dust."], ["Yet the footprints are new."], ["Yours, perhaps."], ["I do not drag my feet."]] },
  { who: "brute", is: (a) => a.rounds, turns: [["Where we going?"], ["Round."], ["Then where?"], ["Round again."]] },
  // Mixed company
  { is: (a, b) => a.hp < 0.6 && b.hp > 0.8, turns: [["Ow. Is it bad? Tell me it isn't bad.", "Hold this while I tie it off."], ["It isn't bad.", "Is that meant to be on the outside?"], ["You didn't look!", "Just hold it, {you}."], ["I don't need to. Keep pressing on it.", "You'll live. Look at me. You'll live."]] },
  { is: (a) => a.trait === "craven", turns: [["What was that?", "{You}? Did you hear something?"], ["Your own teeth.", "It's the wind."], ["There! Again!", "There is no wind. We're underground."], ["Quiet. I heard it too.", "Then stand still and don't breathe."]] },
];

/** Rarely two of them fall out over something. It ends in blows, or one lets it be (talk.ts). */
export const QUARRELS: Topic[] = [
  { who: "rough", moods: ["angry", "neutral", "angry", "angry"], turns: [
    ["That's my bread.", "You were asleep on watch!", "Give it back.", "Your turn to carry the sack."],
    ["Was your bread.", "I was resting my eyes.", "Give what back?", "I carried it yesterday."],
    ["Say that again.", "With your mouth open?", "My lucky tooth. I can see it on your string.", "You dropped it yesterday!"],
    ["Was. Your. Bread.", "Shut yours, then!", "Finders keepers!", "On your foot. And I'd do it again."]] },
  { who: "plain", moods: ["angry", "neutral", "angry", "angry"], turns: [
    ["You said left. Left was a dead end.", "You've had your share."],
    ["I said right. You never listen.", "That was a small share."],
    ["I've followed you for an hour!", "It was the same as mine."],
    ["Then lead, if you're so clever!", "Then yours was small too. Give it here!"]] },
  { who: "high", moods: ["angry", "neutral", "angry", "disgusted"], turns: [
    ["You moved my books.", "That victory was mine."],
    ["I put them in order.", "You arrived when it was over."],
    ["They were in order.", "I struck the final blow."],
    ["They were in a heap. As is your mind.", "You struck a corpse."]] },
  { who: "brute", moods: ["angry", "neutral", "angry", "angry"], turns: [
    ["You eat my sheep.", "You stand in my spot."],
    ["Sheep was walking. Sheep was free.", "Floor is everybody's."],
    ["Sheep had name!", "This floor mine!"],
    ["Sheep had good taste.", "Make me move!"]] },
];

/** As rarely, they laugh together, */
export const JOKES: Topic[] = [
  { who: "rough", moods: ["happy", "neutral", "happy", "laugh"], turns: [
    ["What do you call an adventurer with no legs?", "I told the new one to go and feed the hydra."],
    ["What?", "You didn't."],
    ["Dinner.", "Asked me which end."],
    ["Ha ha! Dinner! That's good, that is!", "Ha ha ha! Oh, stop. It hurts!"]] },
  { who: "plain", moods: ["happy", "happy", "happy", "laugh"], turns: [
    ["Remember when the captain sat on that mimic?", "I knocked on a door today. Something knocked back."],
    ["He named it before it bit him.", "What did you do?"],
    ["He wanted to keep the chair!", "I said sorry, wrong door."],
    ["Ha ha! Oh, he still walks funny.", "Ha ha! And then you ran."]] },
  { who: "high", moods: ["neutral", "neutral", "happy", "laugh"], turns: [
    ["My apprentice asked me how to live forever.", "An adventurer asked me the way out."],
    ["And what did you say?", "Did you tell him?"],
    ["To start with today, and keep quiet.", "I said, up."],
    ["Ha! You are getting soft.", "Ha ha! Cruel. And quite correct."]] },
  { who: "brute", moods: ["happy", "neutral", "happy", "laugh"], turns: [
    ["Me tell joke. Goblin walk into wall.", "Me hide behind tree. Nobody find me."],
    ["Then what?", "Where tree?"],
    ["Then me laugh.", "Me holding tree."],
    ["Ha ha ha! Good joke! Tell again!", "Ha ha! You so clever!"]] },
];

const kind = (a: Ctx) => a.trait !== "cruel";
/** or one thanks or admires the other. The cruel never do, nor do demons and the dead. */
export const PRAISE: Topic[] = [
  { who: "rough", is: kind, moods: ["thoughtful", "neutral", "happy", "happy"], turns: [
    ["You pulled me out of that pit. I haven't forgotten.", "Nobody swings a blade like you do."],
    ["You'd have done the same.", "You trying to borrow money?"],
    ["I'd have thought about it first.", "No. I mean it."],
    ["Ha! That's why I like you.", "Huh. Well. Thanks."]] },
  { who: "plain", is: kind, moods: ["thoughtful", "neutral", "happy", "happy"], turns: [
    ["You stayed with me when the others ran. Thank you.", "I watched you fight today. You're good."],
    ["My legs wouldn't move.", "I had a good teacher."],
    ["All the same. You stayed.", "Who?"],
    ["I'd stay again. Don't tell my legs.", "You. Didn't you know?"]] },
  { who: "elf naga", is: kind, moods: ["thoughtful", "neutral", "neutral", "happy"], turns: [
    ["Your spellwork last night was flawless.", "I owe you my life. It is an awkward debt."],
    ["You noticed?", "Consider it paid."],
    ["I notice everything. I praise very little.", "I would rather not. It suits me to owe you."],
    ["Then I shall treasure it.", "Then we are friends, I suppose."]] },
  { who: "brute", is: kind, moods: ["happy", "happy", "thoughtful", "happy"], turns: [
    ["You strong.", "You give me your meat. Why?"],
    ["You strong too.", "You look hungry."],
    ["Me like you.", "Nobody ever give me meat."],
    ["Me like you too. Not tell others.", "Now somebody do."]] },
];

/** What companions talk about while they rest together. With one of few words, both talk that way. */
export const MATE_TOPICS: Topic[] = [
  { turns: [["How long do we rest?", "My legs have stopped listening to me."], ["Until the bleeding stops.", "Sit. They'll listen again soon enough."], ["Mine stopped an hour ago.", "And if something comes?"], ["Then a while longer, and quietly.", "Then we stand up anyway. We always do."]] },
  { turns: [["Do you still remember why you came down here?", "What will you do with your share, after?"], ["Gold, at first.", "There isn't an after. Not for people like us."], ["And now?", "Humour me."], ["Now I just want to see the bottom.", "A roof. A door that locks. Bread every day."]] },
  { turns: [["That last one nearly had me.", "You were slow back there."], ["I saw. You were lucky.", "I was counting its teeth."], ["Luck runs out.", "Count faster next time."], ["Then we'd better be good as well.", "Next time I'll leave you a few."]] },
  { turns: [["Can you hear that? Water, somewhere below.", "Listen. The walls are breathing."], ["It's always water.", "That's your own breath."], ["Or something drinking it.", "Is it? Hold yours, then."], ["Rest. I'll keep one ear open.", "Never mind. Rest."]] },
  { turns: [["Who taught you to fight like that?", "Where did you learn your letters?"], ["Nobody. Everyone. The ones I lost to.", "A priest. Before the fever took the village."], ["Hard teachers.", "I'm sorry."], ["The only kind that stay with you.", "Don't be. It was a long time ago."]] },
  { is: (a) => a.depth >= 8, turns: [["We're deeper than anyone I knew ever went.", "The air is different this deep."], ["And still going.", "Heavier. Older."], ["Does it frighten you?", "Do you think anyone's been here before us?"], ["Every step. I go on anyway.", "Someone. Look at the walls. Someone always has."]] },
  { turns: [["Your boots are worn through.", "Have you anything to eat?"], ["They'll last to the next floor.", "Half a biscuit. It's gone green."], ["You said that two floors ago.", "Green is a kind of food."], ["And here we are. Two floors further.", "Give it here, then."]] },
  { is: (a) => a.hp < 0.7, turns: [["Hold still. Let me look at that.", "You're bleeding again."], ["It's nothing.", "I know. Leave it."], ["It's deep. Don't be a fool.", "It won't close by itself."], ["Fine. Quickly, then.", "Then it'll close while we sit. Leave it."]] },
  { turns: [["Do you pray?", "Does your god answer you?"], ["Only when it's quiet like this.", "Sometimes. Never in words."], ["Does it help?", "How do you know it's listening?"], ["It helps me sit still.", "I'm still breathing. That's how."]] },
  { turns: [["Wake me if anything moves.", "I'll take first watch."], ["Everything moves down here.", "You took it last time."], ["Anything that moves towards us.", "Then I'll take it again."], ["All right. Sleep.", "Suit yourself. Wake me if it's big."]] },
  { is: (a) => a.runes > 0, turns: [["Show me the rune again.", "It hums at night. Did you know that?"], ["Why? It hasn't changed.", "Runes don't hum."], ["I like to know it's real.", "This one does. Like it's waiting."], ["It's real. So is the rest of the way.", "Then let it wait. We're not done."]] },
  { who: "brute", turns: [["Me tired.", "Belly empty."], ["Me too. Sit.", "Eat later. Many things to eat down here."], ["Big fight soon?", "Things here taste bad."], ["Always big fight. Rest now.", "Still food."]] },
  { who: "brute", turns: [["You snore loud.", "Me count enemies. Many."], ["Me not sleep. Me think.", "How many?"], ["Think loud then.", "More than fingers."], ["Me stop. Then you snore.", "Then we hit more."]] },
];

/** What they call you, by your species. The first is always fitting. */
export const EPITHETS: Record<string, string[]> = {
  SP_HUMAN: ["human"], SP_MINOTAUR: ["minotaur", "bull"], SP_DEEP_ELF: ["elf", "pointy-ear"], SP_MOUNTAIN_DWARF: ["dwarf", "beard"], SP_GARGOYLE: ["gargoyle", "statue"], SP_MERFOLK: ["merfolk", "fish"], SP_TROLL: ["troll"],
  SP_OGRE: ["ogre"], SP_ONI: ["oni"], SP_NAGA: ["naga", "snake"], SP_KOBOLD: ["kobold", "runt"], SP_SPRIGGAN: ["spriggan", "mouse"], SP_TENGU: ["tengu", "bird"], SP_VINE_STALKER: ["vine stalker", "weed"],
  SP_MUMMY: ["mummy", "bag of bandages"], SP_GHOUL: ["ghoul"], SP_VAMPIRE: ["vampire", "leech"], SP_REVENANT: ["revenant", "corpse"], SP_DEMIGOD: ["demigod"], SP_DEMONSPAWN: ["demonspawn", "hellspawn"], SP_FELID: ["cat"], SP_OCTOPODE: ["octopode", "squid"],
  SP_FORMICID: ["formicid", "ant"], SP_BARACHI: ["barachi", "frog"], SP_GNOLL: ["gnoll", "dog"], SP_DJINNI: ["djinni"], SP_ARMATAUR: ["armataur"], SP_COGLIN: ["coglin", "tin can"], SP_POLTERGEIST: ["poltergeist", "spook"], SP_HILL_ORC: ["orc"], SP_BASE_DRACONIAN: ["draconian", "lizard"],
};

/** Their own names are put together from these. */
export const SYLLABLES: Record<string, [string[], string[]]> = {
  orc: [["Gr", "Urg", "Mok", "Sha", "Dur", "Bor", "Kraz", "Lug"], ["ak", "nar", "gul", "dosh", "bash", "mog", "zug"]],
  goblin: [["Nib", "Sni", "Fiz", "Pok", "Gik", "Rik", "Zib", "Mig"], ["bit", "kin", "zle", "ket", "nab", "wick", "go"]],
  kobold: [["Tik", "Yip", "Rek", "Dib", "Kib", "Ska"], ["nik", "rit", "ka", "pip", "eek"]],
  gnoll: [["Harr", "Yegg", "Ruk", "Skar", "Grash"], ["ag", "na", "uf", "eth", "oo"]],
  ogre: [["Og", "Bum", "Dug", "Mug", "Thud", "Gor"], ["", "bo", "ga", "ump", "lug"]],
  elf: [["Ael", "Ithi", "Syl", "Caer", "Nael", "Vae", "Lor"], ["riel", "nor", "thas", "wen", "dir", "lith"]],
  undead: [["Mor", "Ash", "Vel", "Oss", "Nek", "Sep"], ["tis", "ar", "uth", "ian", "ule", "eth"]],
  demon: [["Xal", "Baz", "Vor", "Izz", "Mal", "Qeth"], ["goth", "rax", "ul", "phet", "zeb"]],
  naga: [["Ssa", "Vash", "Nesh", "Issa", "Zar"], ["ira", "eth", "kar", "is", "ana"]],
  draconian: [["Rha", "Krath", "Vyr", "Tza", "Ember"], ["gon", "rax", "ix", "dor", "ath"]],
  merfolk: [["Nere", "Cor", "Mar", "Tid", "Pel"], ["us", "ina", "al", "eo", "is"]],
  centaur: [["Chi", "Nes", "Phol", "Eury", "Hyl"], ["ron", "sos", "us", "tion", "as"]],
  dwarf: [["Bal", "Dor", "Thr", "Gim", "Nor"], ["in", "grim", "ur", "bek", "dal"]],
  spriggan: [["Pip", "Thist", "Bram", "Wisp", "Fen"], ["le", "kin", "wick", "ry", "low"]],
  tengu: [["Kar", "Hoto", "Tsu", "Sora", "Yama"], ["ki", "ro", "ta", "mi", "bu"]],
  holy: [["Seraph", "Aur", "Uri", "Cas", "Lum"], ["iel", "ael", "ion", "eth"]],
  human: [["Tom", "Ed", "Wil", "Mar", "Hal", "Jo", "Ros", "Ber", "An", "Gar"], ["bert", "win", "ric", "ta", "da", "ley", "lan", "nard"]],
};
