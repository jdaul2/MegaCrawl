// What the change log in the main menu keeps covered until it is clicked, because it gives away a secret.
// From now on a commit message marks it itself, ||like this||; these are the passages of older commits.
export const SPOILERS = [
  // The goblins' kitchen
  "The goblins' stew can be drunk, for better or worse, and the pot is empty after",
  // Keys
  "humanoids have one about 1 in 120, vault guards 1 in 4.",
  "Locked treasure rooms with a grand treasure chest inside; grand chests also stand about now and then, and always hold an artefact and a pile of gold. A rare prison cell with a mercenary in it, who comes along for nothing once let out.",
  "statues, the stone victim, the idol, the shade, the giant's ribs, seals, braziers, bells, levers, dials, the camp, the kitchen, the library, the tavern and more",
  // The mysteries, the map and the view
  "A last stand worth looking at, the X hidden until the map is whole",
  "shooting stars, torches in the mountains, bats, birds and something in the haze; a stinger for the moon, and talk of it",
  "The moon back to its old size",
  "A moon that watches and blinks",
  "Moonlit skies (and moonrise) show a big crescent moon with a face on its dark side, photoreal, baked into public/sky/moon-face.png and drawn by the sky shader. Now and then it blinks, but only while you are looking straight at it.",
  "Concept sheets for the moon's face, painted and photoreal.",
  "the graveyard's explanations, the intro's paragraph of mode rules, the map, X and bell messages, and the puzzle props' descriptions and feedback",
  "without loading the moon's picture",
  "fliers from far out",
  "Through a balcony, what flies in is seen far out in the sky first, coming closer.",
  "bones at a supper look like the other bones, and neat piles of gear are a real shield, sword and helmet.",
  "pages, map pieces, journals, tablets and painted stars",
  "The painted stars sit on the room's real ceiling",
  "(balcony escapes among them) and four mysteries that run through the dungeon",
  "The gravestone cipher: each character's death carves a letter in the graveyard; the word unlocks the Gravedigger background",
  "with a clue cut into them",
  "Fliers that swoop in from the sky over balconies",
  // Levers and fountains
  "hidden rooms behind levers",
  "Now and then a floor has an iron lever near a blank stretch of wall. Pull it and the wall grinds up into the ceiling, showing a small room with gold and a couple of good items.",
  "Now and then one is blessed: it shimmers gold, cures mutations, poison, ailments and drain and fills you up; or what you drop into it comes out enchanted, holy or an artefact. Either way it is a plain fountain afterwards.",
];

/** A line of the log with its old secrets marked ||like this||. */
export function markSpoilers(line: string): string {
  for (const s of SPOILERS) if (line.includes(s) && !line.includes(`||${s}||`)) line = line.replace(s, () => `||${s}||`);
  return line;
}
