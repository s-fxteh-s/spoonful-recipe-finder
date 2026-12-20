// JavaScript for the browser. The site also works without it:
// this file only makes some actions faster by not reloading the page.

// Sends a POST request and returns the JSON answer
async function postForm(form) {
  const token = form.querySelector('[name=_csrf]').value;
  const response = await fetch(form.action, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-CSRF-Token': token,
    },
    body: '{}',
  });
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

/* ---------- Mobile menu ---------- */
function setUpMenu() {
  const button = document.querySelector('.nav-toggle');
  const menu = document.getElementById('site-nav');
  if (!button || !menu) return;

  button.addEventListener('click', () => {
    const isOpen = menu.classList.toggle('open');
    button.setAttribute('aria-expanded', isOpen); // tells screen readers if the menu is open
  });
}

/* ---------- Heart buttons: save or remove a recipe ---------- */
async function toggleFavourite(event) {
  event.preventDefault(); // do not send the form the normal way
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;

  try {
    const answer = await postForm(form);

    // On the recipe page, reload to show or hide the rating and notes
    if (form.hasAttribute('data-label')) {
      window.location.reload();
      return;
    }

    // On the cards, the next click should do the opposite
    const id = form.dataset.fav;
    const name = form.closest('.card').querySelector('.card-title').textContent;
    button.setAttribute('aria-pressed', answer.saved); // the CSS fills in the heart
    if (answer.saved) {
      form.action = `/cookbook/${id}/delete`;
      button.setAttribute('aria-label', `Remove ${name} from cookbook`);
    } else {
      form.action = `/cookbook/${id}`;
      button.setAttribute('aria-label', `Save ${name} to cookbook`);
    }
  } catch (err) {
    form.submit(); // something went wrong, so send the form normally
  }
  button.disabled = false;
}

/* ---------- "Another one" button on the home page ---------- */
function loadImage(url) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = resolve;
    image.onerror = resolve;
    image.src = url;
  });
}

function setUpFeaturedRecipe() {
  const box = document.querySelector('[data-featured]');
  if (!box) return;
  const button = box.querySelector('[data-f-shuffle]');

  button.addEventListener('click', async (event) => {
    event.preventDefault();
    button.setAttribute('aria-busy', 'true');
    box.classList.add('is-loading');

    try {
      const response = await fetch('/api/random');
      if (!response.ok) throw new Error('Request failed');
      const recipe = await response.json();

      const recipeUrl = `/recipe/${recipe.id}/${recipe.slug}`;
      const imageUrl = `${recipe.thumb}/medium`;
      await loadImage(imageUrl); // wait for the picture so the text and picture change together

      const image = box.querySelector('[data-f-img]');
      image.src = imageUrl;
      image.alt = recipe.name;

      const link = box.querySelector('[data-f-link]');
      link.textContent = recipe.name;
      link.href = recipeUrl;

      box.querySelector('[data-f-view]').href = recipeUrl;
      box.querySelector('[data-f-meta]').textContent = recipe.meta;
      box.querySelector('[data-f-status]').textContent = `New suggestion: ${recipe.name}`;
    } catch (err) {
      window.location.reload(); // the page shows a new random recipe after a reload
    }

    button.removeAttribute('aria-busy');
    box.classList.remove('is-loading');
  });
}

/* ---------- Shopping list: tick an item ---------- */
async function toggleItem(event) {
  event.preventDefault();
  const form = event.currentTarget;

  try {
    const answer = await postForm(form);
    form.querySelector('button').setAttribute('aria-checked', answer.checked);

    // Update the number of items left, the progress bar and the number in the menu
    const itemsLeft = document.querySelector('[data-shop-left]');
    if (itemsLeft) itemsLeft.textContent = answer.count;

    const progressBar = document.querySelector('[data-shop-progress]');
    if (progressBar) progressBar.value = progressBar.max - answer.count;

    const badge = document.querySelector('[data-shop-badge]');
    if (badge) badge.firstChild.textContent = answer.count;
  } catch (err) {
    form.submit();
  }
}

/* ---------- Start ---------- */
document.documentElement.classList.add('js'); // lets the CSS know that JavaScript works

document.addEventListener('DOMContentLoaded', () => {
  setUpMenu();
  setUpFeaturedRecipe();

  for (const form of document.querySelectorAll('form.fav-form')) {
    form.addEventListener('submit', toggleFavourite);
  }
  for (const form of document.querySelectorAll('form[data-toggle]')) {
    form.addEventListener('submit', toggleItem);
  }
  // The sort menu in the cookbook sends its form as soon as it changes
  for (const select of document.querySelectorAll('[data-autosubmit]')) {
    select.addEventListener('change', () => select.form.submit());
  }
  // The print buttons are hidden in the HTML because they need JavaScript
  for (const button of document.querySelectorAll('[data-print]')) {
    button.hidden = false;
    button.addEventListener('click', () => window.print());
  }
});
