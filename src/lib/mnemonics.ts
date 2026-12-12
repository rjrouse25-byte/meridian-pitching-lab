import { normalize } from './names';

// Concrete pictures for names or name parts that are already everyday words.
// Suggestions come from the name only. The face feature is always chosen by the coach.
const IMAGES: Record<string, string> = {
  archer: 'an archer drawing a bow',
  baker: 'a baker pulling bread from an oven',
  banks: 'a bank vault door',
  bell: 'a ringing bell',
  bird: 'a bird taking off',
  bishop: 'a chess bishop',
  black: 'a chalkboard',
  bo: 'a bow tied on a gift',
  bridges: 'a long bridge',
  brook: 'a babbling brook',
  brooks: 'a babbling brook',
  brown: 'a brown bear',
  bush: 'a round green bush',
  carter: 'a horse pulling a cart',
  cash: 'a stack of cash',
  castle: 'a stone castle',
  chase: 'a dog chasing a ball',
  church: 'a white church steeple',
  cole: 'a lump of coal',
  colt: 'a young horse',
  cook: 'a chef with a big pot',
  cooper: 'a barrel maker hammering a barrel',
  crane: 'a construction crane',
  dale: 'a green valley',
  day: 'a bright sunrise',
  dean: 'a dean in a cap and gown',
  drew: 'a pencil sketch',
  field: 'an open ball field',
  fields: 'an open ball field',
  fisher: 'someone casting a fishing line',
  fischer: 'someone casting a fishing line',
  fletcher: 'feathers on an arrow',
  ford: 'a truck crossing a river',
  fox: 'a red fox',
  frost: 'frost on a windshield',
  glen: 'a quiet valley',
  glenn: 'a quiet valley',
  gold: 'a gold bar',
  grant: 'a big check',
  gray: 'a gray storm cloud',
  green: 'fresh green paint',
  hale: 'hail bouncing off the dugout roof',
  hall: 'a long hallway',
  hart: 'a deer with antlers',
  hill: 'a steep hill',
  hunter: 'a hunter in orange',
  jack: 'a car jack lifting a tire',
  jay: 'a blue jay',
  king: 'a gold crown',
  knight: 'a knight in armor',
  lake: 'a calm lake',
  lane: 'a running lane',
  little: 'a tiny toy',
  mason: 'a brick mason laying bricks',
  mike: 'a microphone',
  miller: 'a flour mill wheel',
  moon: 'a full moon',
  page: 'a turning book page',
  parker: 'a full parking lot',
  porter: 'a porter pushing a luggage cart',
  price: 'a price tag',
  reed: 'reeds by a pond',
  reyes: 'rays of sunshine',
  rhodes: 'a road map',
  ridge: 'a mountain ridge',
  rivers: 'a rushing river',
  rose: 'a red rose',
  ryder: 'a rider on a horse',
  sawyer: 'a saw cutting wood',
  shepherd: 'a shepherd with sheep',
  silva: 'a silver coin',
  silver: 'a silver trophy',
  smith: 'a blacksmith at an anvil',
  snow: 'a snowball',
  stone: 'a smooth stone',
  star: 'a shining star',
  steel: 'a steel beam',
  summer: 'a sunny pool day',
  swan: 'a white swan',
  taylor: 'a tailor with a tape measure',
  thorn: 'a thorny rose stem',
  thornton: 'a thorny rose stem',
  turner: 'a spatula flipping pancakes',
  ty: 'a necktie',
  walker: 'someone walking a dog',
  weaver: 'a loom weaving cloth',
  white: 'fresh white snow',
  winter: 'a snowy winter day',
  wolf: 'a gray wolf',
  wood: 'a stack of firewood',
  woods: 'a pine forest',
  young: 'a baby rattle',
};

/** Returns picture suggestions for any part of the name that is an everyday word. */
export function suggestImages(firstName: string, lastName: string, preferredName = ''): string[] {
  const parts = [preferredName || firstName, lastName]
    .flatMap((p) => p.split(/[\s-]+/))
    .map(normalize)
    .filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    if (IMAGES[p]) out.push(`${capitalize(p)}: ${IMAGES[p]}`);
    else {
      // Try the name's opening chunk (Thornton starts with thorn).
      const key = Object.keys(IMAGES)
        .filter((k) => k.length >= 4 && p.startsWith(k))
        .sort((a, b) => b.length - a.length)[0];
      if (key) out.push(`${capitalize(p)} starts like ${key}: ${IMAGES[key]}`);
    }
  }
  return out;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
