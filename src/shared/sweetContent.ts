import type { LoveJarCategory, MoodOption, PingPreset } from './types.ts';

export const LOVE_JAR_META: Record<LoveJarCategory, { label: string; tone: string }> = {
  sweet: { label: 'Sweet Note', tone: '#ff7aa8' },
  memory: { label: 'Memory', tone: '#ffd37a' },
  promise: { label: 'Promise', tone: '#8cf5d2' },
  spicy: { label: 'Flirty', tone: '#ff8da1' },
  gratitude: { label: 'Gratitude', tone: '#b79aff' },
};

export const COUPON_TEMPLATES: Array<{ title: string; description: string }> = [
  { title: 'Breakfast in bed', description: 'Warm pancakes, coffee, and zero morning chores.' },
  { title: '20-minute shoulder massage', description: 'Slow, phone-free, candlelit calm whenever you ask.' },
  { title: 'Movie night veto', description: 'You pick the film and the snacks — zero complaints allowed.' },
  { title: 'Midnight voice letter', description: 'A 3-minute audio note reading five things I adore about you.' },
  { title: 'Cook your craving', description: 'I make (or order) your absolute favorite comfort meal.' },
  { title: 'One guilt-free raincheck', description: 'Redeem anytime for an extra hour of cuddling or rest.' },
  { title: 'Surprise date plan', description: 'I plan every detail from playlist to dessert — just show up.' },
  { title: 'Handwritten postcard', description: 'A real paper note mailed to your door with a wax seal.' },
];

export const DATE_WHEEL_FALLBACKS = [
  'Candlelight pasta night + slow dance in the kitchen',
  'Stargazing video call with matching hot cocoa',
  'Two-player cozy movie marathon in blanket forts',
  'Paint each other’s portrait (no peeking till reveal!)',
  'Golden hour walk & ice cream date',
  'Cook a recipe from a country we want to visit',
  'Read our oldest messages aloud and laugh together',
  'Playlist swap: pick 5 songs that remind you of us',
];

export const THIS_OR_THAT_DECK: Array<{ prompt: string; a: string; b: string }> = [
  { prompt: 'Our dream weekend escape', a: 'Beach sunrise cottage', b: 'Snowy mountain cabin' },
  { prompt: 'Friday night magic', a: 'Cook dinner together', b: 'Takeout & blanket fort' },
  { prompt: 'Morning ritual together', a: 'Coffee in bed', b: 'Slow morning walk' },
  { prompt: 'Our signature love language', a: 'Words & love letters', b: 'Long tight hugs' },
  { prompt: 'Perfect date surprise', a: 'Handwritten poem', b: 'Spontaneous road trip' },
  { prompt: 'Late night craving', a: 'Warm chocolate cake', b: 'Midnight street tacos' },
  { prompt: 'Dream city trip', a: 'Paris in the rain', b: 'Tokyo under lanterns' },
  { prompt: 'Rainy afternoon plan', a: 'Board games & tea', b: 'Nap tangled up together' },
  { prompt: 'How we celebrate wins', a: 'Fancy dress-up dinner', b: 'Living room dance party' },
  { prompt: 'Golden hour vibe', a: 'Rooftop sunset view', b: 'Picnic by the water' },
  { prompt: 'Vacation tempo', a: 'Every hour planned', b: 'Zero alarm, pure wander' },
  { prompt: 'Cute couple habit', a: 'Matching cozy hoodies', b: 'Shared morning playlist' },
  { prompt: 'Long-distance favorite', a: 'Falling asleep on call', b: 'Voice notes all day' },
  { prompt: 'Anniversary keepsake', a: 'Printed photo book', b: 'Time capsule letter box' },
  { prompt: 'Sweetest compliment', a: '“You feel like home”', b: '“You make me laugh hardest”' },
  { prompt: 'First dance style', a: 'Slow swaying classic', b: 'Upbeat joyful spin' },
];

export const WOULD_YOU_RATHER_DECK: Array<{ prompt: string; a: string; b: string }> = [
  {
    prompt: 'If we got an extra magic Sunday together…',
    a: 'Spend the whole day exploring somewhere new',
    b: 'Never leave the blanket fort & order everything in',
  },
  {
    prompt: 'To feel closer tonight across the distance…',
    a: 'Watch our favorite movie synced on a live call',
    b: 'Read each other a heartfelt 5-line letter out loud',
  },
  {
    prompt: 'Would you rather relive…',
    a: 'The exact day we first started talking',
    b: 'Our happiest laugh-till-we-cry memory together',
  },
  {
    prompt: 'If we owned a tiny couple shop…',
    a: 'Late-night bakery & book café',
    b: 'Coastal flower shop & vinyl records',
  },
  {
    prompt: 'Pick one superpower just for us two:',
    a: 'Instant teleport for 10-minute hugs anytime',
    b: 'Always know the exact moment the other thinks of you',
  },
  {
    prompt: 'On a surprise anniversary morning…',
    a: 'Find boarding passes under your pillow',
    b: 'Wake up to breakfast, flowers & a thick scrapbook',
  },
  {
    prompt: 'Would you rather receive every day…',
    a: 'A 30-second sleepy voice note before bed',
    b: 'One unexpected candid photo of my day',
  },
  {
    prompt: 'For our next milestone trip…',
    a: 'Rent a camper van down the coast',
    b: 'Stay in a boutique rooftop hotel in a big city',
  },
  {
    prompt: 'Which keepsake melts your heart more?',
    a: 'A jar with 100 handwritten reasons I love you',
    b: 'A playlist with a story behind every song',
  },
  {
    prompt: 'Pick our silly couple superpower:',
    a: 'Cook like Michelin chefs together on the first try',
    b: 'Sing every duet like we are headlining a stadium',
  },
];

export const MOOD_OPTIONS: MoodOption[] = [
  { id: 'smitten', label: 'Smitten', emoji: '🥰' },
  { id: 'missing', label: 'Missing you', emoji: '🥺' },
  { id: 'cozy', label: 'Cozy', emoji: '☕' },
  { id: 'playful', label: 'Playful', emoji: '😜' },
  { id: 'hug', label: 'Need a hug', emoji: '🫂' },
  { id: 'grateful', label: 'Grateful', emoji: '🙏' },
  { id: 'dreamy', label: 'Dreamy', emoji: '✨' },
  { id: 'proud', label: 'Proud of us', emoji: '🌟' },
];

export const PING_PRESETS: PingPreset[] = [
  { id: 'thinking', label: 'Thinking of you', message: 'just paused everything because you crossed my mind.' },
  { id: 'kiss', label: 'Virtual kiss', message: 'sent a warm kiss straight across the distance.' },
  { id: 'hug', label: 'Tight hug', message: 'wrapped you in a ten-second virtual squeeze.' },
  { id: 'morning', label: 'Good morning', message: 'wished you the softest, brightest morning, love.' },
  { id: 'night', label: 'Sleep tight', message: 'tucked you in from afar. Sweet dreams tonight.' },
  { id: 'proud', label: 'So proud of you', message: 'wants you to know how deeply proud of you they are.' },
];

export const CHAT_ICEBREAKERS: string[] = [
  'Tell me one tiny thing that made you smile today.',
  'What is a memory of us that feels warm right now?',
  'If I were right beside you for 10 minutes, what should we do?',
  'Drop a song lyric that sounds like us.',
  'Quick: hug, forehead kiss, or slow dance in the kitchen?',
  'What are you looking forward to most when we meet next?',
];

export const OPEN_WHEN_PRESETS: string[] = [
  'Open when you miss me',
  'Open when you had a long day',
  'Open when you cannot sleep',
  'Open when you need a laugh',
  'Open when you doubt yourself',
  'Open on our anniversary',
];
