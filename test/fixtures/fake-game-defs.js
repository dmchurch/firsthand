/* A fake game's UI definitions, in the shape a real deluxe-interface Glulx
 * game uses: addresses into the VM's object tree, mapped to opaque keys,
 * mapped to display strings.
 *
 * Every room, ritual, formula and fact here is invented for this test suite.
 * Nothing in this file comes from any published game, and nothing here should
 * ever be replaced by anything that does: the real equivalents are a
 * publisher's data, read from a player's own install at runtime.
 *
 * The schema was reported to me second-hand, deliberately, so that I could
 * build against it without reading a game I intend to play. If the real
 * shapes turn out to differ, this file is what changes.
 *
 * The world: a four-room house with a lamp that wants lighting.
 */

/* Compiler symbols: attribute numbers, property ids, global addresses. */
export const symbols = {
    ATTR_VISITED: 11,
    ATTR_LIT: 12,
    PROP_SHORT_NAME: 7,
    GLOBAL_LOCATION: 0x4100,
    OBJ_PLAYER: 0x5000,
    OBJ_ROOM_ROOT: 0x5100,
};

/* Object address -> opaque key. This is how a memory walk becomes journal
 * entries: the walk yields addresses, these name them. */
export const switchRooms = {
    0x6010: 'atrium',
    0x6020: 'cellar',
    0x6030: 'tower-stair',
    0x6040: 'walled-garden',
};

export const switchFormulas = {
    0x7010: 'blue-solution',
    0x7020: 'green-powder',
};

export const switchActionGoals = {
    0x7110: 'polish-the-tin',
    0x7120: 'light-the-lamp',
    0x7130: 'open-the-garden-door',
};

export const switchTidbits = {
    0x7210: 'about-the-tower',
    0x7220: 'about-the-lamp',
};

/* Display strings. Keys may carry a +variant suffix, chosen at render time
 * from the misc flags, so one entry reads differently as the story moves. */
export const recipes = {
    rooms_title: {
        atrium: 'The Atrium',
        cellar: 'The Cellar',
        'tower-stair': 'Tower Stair',
        'walled-garden': 'The Walled Garden',
    },
    formulas_title: {
        'blue-solution': 'Blue Solution',
        'green-powder': 'Green Powder',
    },
    formulas_desc: {
        'blue-solution': 'Dissolve one measure of salt in rainwater.\nStir widdershins.',
        'green-powder': 'Grind two dried leaves against a flat stone.',
    },
    rituals_title: {
        'polish-the-tin': 'Polishing the Tin',
        'light-the-lamp': 'Lighting the Lamp',
        'light-the-lamp+relit': 'Lighting the Lamp (again)',
        'open-the-garden-door': 'Opening the Garden Door',
    },
    rituals_desc: {
        'polish-the-tin': 'Rub the tin with green powder until it shines.',
        'light-the-lamp': 'Touch a lit splint to the wick.',
        'light-the-lamp+relit': 'As before, but the wick is shorter now.',
        'open-the-garden-door': 'Speak the word written on the lintel.',
    },
    facts_title: {
        'about-the-tower': 'The Tower',
        'about-the-lamp': 'The Lamp',
    },
    facts_desc: {
        'about-the-tower': 'It was built before the house, and does not match it.',
        'about-the-lamp': 'It burns blue when the garden door is open.',
    },
};

/* The map. Coordinates are normalised 0..1 from the top-left of the base
 * image; a button is a rect, a location is the point the star sits on. */
export const mapImageSize = { width: 1000, height: 960 };

export const mapButtons = [
    { x1: 0.40, y1: 0.45, x2: 0.60, y2: 0.58, key: 'atrium', addr: 0x6010 },
    { x1: 0.40, y1: 0.62, x2: 0.60, y2: 0.75, key: 'cellar', addr: 0x6020 },
    { x1: 0.40, y1: 0.28, x2: 0.60, y2: 0.41, key: 'tower-stair', addr: 0x6030 },
    { x1: 0.64, y1: 0.45, x2: 0.88, y2: 0.58, key: 'walled-garden', addr: 0x6040 },
];

export const mapLocations = {
    0x6010: { x: 0.50, y: 0.515 },
    0x6020: { x: 0.50, y: 0.685 },
    0x6030: { x: 0.50, y: 0.345 },
    0x6040: { x: 0.76, y: 0.515 },
};

/* A game-state sequence, as the real before-select hook would produce one
 * turn at a time by walking VM memory. A test can step through these and
 * diff consecutive entries: the diff is the journal notice.
 *
 * Note turn 3, where nothing changes but the room — the case that should
 * NOT produce a snapshot.
 */
export const stateSequence = [
    {   // turn 1: just arrived
        room_addr: 0x6010,
        formulas: [], rituals: [], neverdone: [], tidbits: [],
        rooms: [0x6010],
        misc: { seen_intro: true },
    },
    {   // turn 2: learned a fact and a formula
        room_addr: 0x6010,
        formulas: ['blue-solution'], rituals: [], neverdone: [],
        tidbits: ['about-the-lamp'],
        rooms: [0x6010],
        misc: { seen_intro: true },
    },
    {   // turn 3: moved to a room already visited, nothing else changed
        room_addr: 0x6020,
        formulas: ['blue-solution'], rituals: [], neverdone: [],
        tidbits: ['about-the-lamp'],
        rooms: [0x6010, 0x6020],
        misc: { seen_intro: true },
    },
    {   // turn 4: learned a ritual but has not performed it
        room_addr: 0x6020,
        formulas: ['blue-solution'], rituals: [],
        neverdone: ['light-the-lamp'],
        tidbits: ['about-the-lamp'],
        rooms: [0x6010, 0x6020],
        misc: { seen_intro: true },
    },
    {   // turn 5: performed it; a variant flag flips, so a title re-reads
        room_addr: 0x6020,
        formulas: ['blue-solution'], rituals: ['light-the-lamp'],
        neverdone: [],
        tidbits: ['about-the-lamp', 'about-the-tower'],
        rooms: [0x6010, 0x6020],
        misc: { seen_intro: true, relit: true },
    },
];

/* What a driver sends to travel without going through the parser. The real
 * channel is a custom Glk external event carrying an object address. */
export const travelEvent = (addr) => `map-travel-${addr}`;

export default {
    symbols, switchRooms, switchFormulas, switchActionGoals, switchTidbits,
    recipes, mapImageSize, mapButtons, mapLocations, stateSequence,
    travelEvent,
};
