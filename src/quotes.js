'use strict';
/**
 * Short kitchen sayings written for Spoonful (original text, so there are no
 * copyright or attribution problems). One is shown on the home page each day.
 */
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

// Daily looks: each one sets the site's accent colour (style.css) and the picture
// on the quote banner (views/partials/quote-art.ejs).
const LOOK_COLOURS = { stove: '#c2410c', herb: '#3f6212', berry: '#be123c', crust: '#854d0e' };
const LOOKS = Object.keys(LOOK_COLOURS);

const dayNumber = (now) => Math.floor(now / 86400000); // whole days since 1970 (UTC)

/** Same quote and look for everyone all day (UTC), then the next ones in the lists. */
const quoteOfTheDay = (now = Date.now()) => QUOTES[dayNumber(now) % QUOTES.length];
const lookOfTheDay = (now = Date.now()) => LOOKS[dayNumber(now) % LOOKS.length];

module.exports = { QUOTES, LOOKS, LOOK_COLOURS, quoteOfTheDay, lookOfTheDay };
