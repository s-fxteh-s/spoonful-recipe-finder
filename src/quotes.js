// The quote and the colour of the day.
// The quotes are our own sayings, so there are no copyright problems.
const QUOTES = [
  'A good meal starts long before the stove is lit: it starts with deciding who you are cooking for.',
  'Season a little, taste often, and let the pot tell you the rest.',
  'The best recipe is the one with your own notes in the margin.',
  'A quiet simmer does more than a hurried boil.',
  'Cook it once to learn it, twice to love it, three times to make it yours.',
  'Every burnt pan is a lesson you will never need to read again.',
  'Fresh herbs forgive a great many mistakes.',
  'An empty fridge is just a recipe waiting for a better question.',
  'Share the first slice and the last spoonful.',
  'Patience is the one ingredient no shop can sell you.',
  'Sharp knife, clear board, calm cook.',
  'Dinner does not have to be perfect to be remembered.',
  'New spices are the cheapest way to travel.',
  'Follow the recipe the first time and your instinct the next.',
];

// Each look has a name and a main colour. The other colours are in style.css
// and the pictures are in views/partials/quote-art.ejs.
const LOOK_COLOURS = {
  stove: '#c2410c',
  herb: '#3f6212',
  berry: '#be123c',
  crust: '#854d0e',
};
const LOOKS = Object.keys(LOOK_COLOURS);

const ONE_DAY = 24 * 60 * 60 * 1000;

// Counts the days since 1 January 1970, so the number goes up by one at midnight (UTC)
function dayNumber(time) {
  return Math.floor(time / ONE_DAY);
}

// % (remainder) starts again at the first quote after the last one
function quoteOfTheDay(time = Date.now()) {
  return QUOTES[dayNumber(time) % QUOTES.length];
}

function lookOfTheDay(time = Date.now()) {
  return LOOKS[dayNumber(time) % LOOKS.length];
}

module.exports = { QUOTES, LOOKS, LOOK_COLOURS, quoteOfTheDay, lookOfTheDay };
