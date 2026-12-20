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

/** Same quote for everyone all day (UTC), then the next one in the list. */
const quoteOfTheDay = (now = Date.now()) => QUOTES[Math.floor(now / 86400000) % QUOTES.length];

module.exports = { QUOTES, quoteOfTheDay };
