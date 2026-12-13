// Progressive enhancement only: every feature also works without JavaScript.
document.documentElement.classList.add('js');

document.addEventListener('DOMContentLoaded', () => {
  // Mobile navigation toggle
  const toggle = document.querySelector('.nav-toggle');
  const nav = document.getElementById('site-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!open));
      nav.classList.toggle('open', !open);
    });
  }

  // Save / unsave recipes without a full page reload
  document.querySelectorAll('form.fav-form').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button');
      const token = form.querySelector('[name=_csrf]').value;
      btn.disabled = true;
      try {
        const res = await fetch(form.action, {
          method: 'POST',
          headers: { Accept: 'application/json', 'X-CSRF-Token': token, 'Content-Type': 'application/json' },
          body: '{}', credentials: 'same-origin',
        });
        if (!res.ok) throw new Error();
        const { saved } = await res.json();
        const id = form.dataset.fav;
        form.action = `/cookbook/${id}${saved ? '/delete' : ''}`;
        btn.setAttribute('aria-pressed', String(saved));
        if (form.hasAttribute('data-label')) {
          // recipe page: reload so the notes / rating panel appears or disappears
          window.location.reload();
          return;
        }
        const name = form.closest('.card')?.querySelector('.card-title')?.textContent || 'recipe';
        btn.setAttribute('aria-label', `${saved ? 'Remove' : 'Save'} ${name} ${saved ? 'from' : 'to'} cookbook`);
      } catch {
        form.submit(); // fall back to a normal form post
      } finally {
        btn.disabled = false;
      }
    });
  });

  // Homepage: swap the featured recipe in place without leaving the page
  const featured = document.querySelector('[data-featured]');
  const shuffle = featured?.querySelector('[data-f-shuffle]');
  if (shuffle) {
    shuffle.addEventListener('click', async (e) => {
      e.preventDefault();
      shuffle.setAttribute('aria-busy', 'true');
      featured.classList.add('is-loading');
      try {
        const res = await fetch('/api/random', { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error();
        const m = await res.json();
        const href = `/recipe/${m.id}/${m.slug}`;
        const img = featured.querySelector('[data-f-img]');
        await new Promise((ok) => { const pre = new Image(); pre.onload = pre.onerror = ok; pre.src = `${m.thumb}/medium`; });
        img.src = `${m.thumb}/medium`; img.alt = m.name;
        const link = featured.querySelector('[data-f-link]');
        link.textContent = m.name; link.href = href;
        featured.querySelector('[data-f-view]').href = href;
        featured.querySelector('[data-f-meta]').textContent = m.meta;
        featured.querySelector('[data-f-status]').textContent = `New suggestion: ${m.name}`;
      } catch {
        window.location.href = '/#featured'; // fall back to reloading the homepage
      } finally {
        shuffle.removeAttribute('aria-busy');
        featured.classList.remove('is-loading');
      }
    });
  }

  // Shopping list: tick items off without reloading
  document.querySelectorAll('form[data-toggle]').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button');
      try {
        const res = await fetch(form.action, { method: 'POST', credentials: 'same-origin',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': form.querySelector('[name=_csrf]').value }, body: '{}' });
        if (!res.ok) throw new Error();
        const { checked, count } = await res.json();
        btn.setAttribute('aria-checked', String(checked));
        const left = document.querySelector('[data-shop-left]'); if (left) left.textContent = count;
        const bar = document.querySelector('[data-shop-progress]'); if (bar) bar.value = Number(bar.max) - count;
        const badge = document.querySelector('[data-shop-badge]'); if (badge) badge.firstChild.textContent = count;
      } catch { form.submit(); }
    });
  });

  // Auto-submit the sort dropdown
  document.querySelectorAll('[data-autosubmit]').forEach((el) => el.addEventListener('change', () => el.form.submit()));

  // Print button (hidden unless JS is available)
  document.querySelectorAll('[data-print]').forEach((b) => { b.hidden = false; b.addEventListener('click', () => window.print()); });
});
