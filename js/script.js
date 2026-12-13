// Force the custom domain when the GitHub Pages project URL is used
(function () {
  const githubHost = 'tradowner.github.io';
  const customDomain = 'https://tradlinker.com';

  if (window.location.hostname !== githubHost) return;

  let path = window.location.pathname || '/';

  // Convert /tradlinker.com/fr/ -> /fr/
  path = path.replace(/^\/tradlinker\.com(?=\/|$)/, '') || '/';

  const target = customDomain + path + window.location.search + window.location.hash;
  window.location.replace(target);
})();

document.addEventListener('DOMContentLoaded', () => {
  // Share the selected website language with the configuration dashboard.
  try { localStorage.setItem('tradlinker.site_language', document.documentElement.lang); } catch {}
  const menuBtn = document.getElementById('menuToggle');
  const nav = document.getElementById('siteNav');
  const year = document.getElementById('year');
  const pagePanels = [...document.querySelectorAll('.page-panel')];
  const pageMap = new Map(pagePanels.map(p => [p.id, p]));
  const pageLinks = [...document.querySelectorAll('a[href^="#"]')];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mobileMenu = window.matchMedia('(max-width: 1180px)');
  let menuScrollLock = null;

  function updateMenuRoom() {
    if (!nav || !nav.classList.contains('open') || !mobileMenu.matches) return;
    const viewport = window.visualViewport;
    const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    const room = Math.max(0, Math.floor(bottom - nav.getBoundingClientRect().top - 12));
    nav.style.setProperty('--mobile-nav-room', `${room}px`);
  }

  function lockMenuBackground() {
    if (menuScrollLock) return;
    const x = window.scrollX, y = window.scrollY;
    const body = document.body;
    const properties = ['position', 'top', 'left', 'width', 'overflow'];
    const styles = properties.map(name => [name, body.style.getPropertyValue(name), body.style.getPropertyPriority(name)]);
    const header = nav.closest('.site-header');
    let placeholder = null;
    if (header) {
      // The sticky header becomes fixed while the body is frozen. Keep its
      // original space so the content behind it does not jump on iOS.
      placeholder = document.createElement('div');
      placeholder.setAttribute('aria-hidden', 'true');
      placeholder.className = 'mobile-menu-placeholder';
      placeholder.style.height = `${header.getBoundingClientRect().height}px`;
      header.before(placeholder);
    }
    menuScrollLock = {x, y, styles, placeholder};
    body.style.position = 'fixed';
    body.style.top = `${-menuScrollLock.y}px`;
    body.style.left = `${-menuScrollLock.x}px`;
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    document.documentElement.classList.add('mobile-menu-open');
  }

  function unlockMenuBackground() {
    if (!menuScrollLock) return;
    const {x, y, styles, placeholder} = menuScrollLock;
    menuScrollLock = null;
    const root = document.documentElement;
    const behavior = root.style.getPropertyValue('scroll-behavior');
    const priority = root.style.getPropertyPriority('scroll-behavior');
    root.style.setProperty('scroll-behavior', 'auto', 'important');
    root.classList.remove('mobile-menu-open');
    for (const [name, value, oldPriority] of styles) {
      if (value) document.body.style.setProperty(name, value, oldPriority);
      else document.body.style.removeProperty(name);
    }
    placeholder?.remove();
    window.scrollTo(x, y);
    if (behavior) root.style.setProperty('scroll-behavior', behavior, priority);
    else root.style.removeProperty('scroll-behavior');
  }

  function setMenuOpen(open, {restoreFocus = true} = {}) {
    if (!menuBtn || !nav) return;
    const expanded = Boolean(open && mobileMenu.matches);
    const returnFocus = !expanded && restoreFocus && mobileMenu.matches
      && nav.classList.contains('open') && nav.contains(document.activeElement);
    menuBtn.setAttribute('aria-expanded', String(expanded));
    nav.classList.toggle('open', expanded);
    if (expanded) {
      lockMenuBackground();
      updateMenuRoom();
      nav.scrollTop = 0;
      nav.querySelector('a[href]')?.focus({preventScroll: true});
    } else {
      unlockMenuBackground();
      nav.style.removeProperty('--mobile-nav-room');
      if (returnFocus) menuBtn.focus({preventScroll: true});
    }
  }
  const languageLinks = [...document.querySelectorAll('.lang-option[href]')];
  languageLinks.forEach(link => {
    link.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = link.getAttribute('href');
      if (!target) return;

      // Keep the active home section when changing language, exactly like
      // the previous select-based language switcher did.
      const segments = window.location.pathname.split('/').filter(Boolean);
      const onLocaleHome = segments.length === 1;
      const hash = onLocaleHome ? (window.location.hash || '') : '';
      if (!hash) return;

      event.preventDefault();
      window.location.assign(target + hash);
    });
  });

  if (year) year.textContent = new Date().getFullYear();

  if (menuBtn && nav) {
    menuBtn.setAttribute('aria-controls', nav.id);
    menuBtn.addEventListener('click', () => {
      setMenuOpen(!nav.classList.contains('open'));
    });
    nav.addEventListener('click', event => {
      // Routes and language links also close the menu. A language summary
      // merely expands its list and must leave the mobile scroll area open.
      if (event.target.closest('a[href]')) closeMenu();
    });
    document.addEventListener('click', event => {
      if (nav.classList.contains('open') && !nav.contains(event.target) && !menuBtn.contains(event.target)) closeMenu();
    });
    const closeMenuOnFocusOut = event => {
      if (nav.classList.contains('open') && !nav.contains(event.relatedTarget) && !menuBtn.contains(event.relatedTarget)) {
        // Let Tab continue into the page after releasing its scroll lock.
        setMenuOpen(false, {restoreFocus: false});
      }
    };
    nav.addEventListener('focusout', closeMenuOnFocusOut);
    menuBtn.addEventListener('focusout', closeMenuOnFocusOut);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && nav.classList.contains('open')) {
        closeMenu();
        menuBtn.focus();
      }
    });
    const resizeMenu = () => {
      if (!mobileMenu.matches) closeMenu();
      else updateMenuRoom();
    };
    window.addEventListener('resize', resizeMenu, {passive: true});
    window.visualViewport?.addEventListener('resize', updateMenuRoom, {passive: true});
    window.visualViewport?.addEventListener('scroll', updateMenuRoom, {passive: true});
    if (mobileMenu.addEventListener) mobileMenu.addEventListener('change', resizeMenu);
    else mobileMenu.addListener(resizeMenu);
    window.addEventListener('pageshow', closeMenu);
  }

  // Keep the original fade/slide transition; only hide when the observer works.
  const revealEls = document.querySelectorAll('.reveal');
  if (!reduceMotion && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    revealEls.forEach(el => {
      el.classList.add('reveal-pending');
      io.observe(el);
    });
  }

  let currentPageId = pagePanels.find(p => p.classList.contains('is-active'))?.id || 'home';

  function closeMenu() {
    setMenuOpen(false);
  }

  function markActiveLink(pageId) {
    const normalized = '#' + pageId;
    document.querySelectorAll('#siteNav a[href^="#"]').forEach(link => {
      link.classList.toggle('is-active', link.getAttribute('href') === normalized);
    });
  }

  function showPage(pageId, opts = {}) {
    const next = pageMap.get(pageId);
    if (!next) return false;
    const current = pageMap.get(currentPageId);

    if (current && current !== next) {
      current.classList.remove('is-active', 'entering');
      current.classList.add('panel-hidden');
    }

    next.classList.remove('panel-hidden');
    next.classList.add('is-active');

    if (!reduceMotion) {
      next.classList.remove('entering');
      void next.offsetWidth; // restart animation
      next.classList.add('entering');
    }

    currentPageId = pageId;
    markActiveLink(pageId);
    closeMenu();

    if (opts.updateHash !== false && location.hash !== '#' + pageId) {
      history.replaceState(null, '', '#' + pageId);
    }

    if (opts.scrollTop !== false) {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    }

    return true;
  }

  // Init hidden state: use CSS class rather than the HTML hidden attribute, so content remains renderable in the DOM.
  pagePanels.forEach(panel => {
    if (panel.classList.contains('is-active')) {
      panel.classList.remove('panel-hidden');
    } else {
      panel.classList.add('panel-hidden');
    }
  });
  document.documentElement.classList.add('panels-ready');

  // Click navigation / internal page links
  pageLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      const href = link.getAttribute('href');
      if (!href || !href.startsWith('#')) return;
      const targetId = href.slice(1);

      if (!pageMap.has(targetId)) {
        closeMenu();
        return;
      }

      e.preventDefault();
      showPage(targetId, { updateHash: true, scrollTop: true });
    });
  });

  // Clickable home tiles -> dedicated bot pages
  const homeTiles = [...document.querySelectorAll('[data-card-page]')].filter(tile => !tile.matches('a[href]'));
  homeTiles.forEach(tile => {
    const targetId = tile.getAttribute('data-card-page');
    if (!targetId) return;

    tile.style.cursor = 'pointer';

    const openTarget = () => {
      if (pageMap.has(targetId)) {
        showPage(targetId, { updateHash: true, scrollTop: true });
        return;
      }

      const locale = document.documentElement.lang.toLowerCase().split('-')[0] || 'en';
      window.location.assign(`/${locale}/${targetId}/`);
    };

    tile.addEventListener('click', openTarget);
    tile.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openTarget();
      }
    });
  });

  // Offres: boutons -> tuiles explicatives (une seule visible à la fois, sans attribut HTML hidden)
  const offerToggleButtons = [...document.querySelectorAll('[data-offer-toggle]')];
  const offerPanels = [...document.querySelectorAll('[data-offer-panel]')];
  const offerPanelMap = new Map(offerPanels.map(panel => [panel.getAttribute('data-offer-panel'), panel]));

  function showOfferPanel(panelId) {
    if (!offerPanelMap.has(panelId)) return;

    offerPanels.forEach(panel => {
      const isTarget = panel.getAttribute('data-offer-panel') === panelId;
      if (isTarget) {
        panel.classList.remove('offer-panel-hidden');
      } else {
        panel.classList.add('offer-panel-hidden');
      }
    });

    offerToggleButtons.forEach(btn => {
      const isActive = btn.getAttribute('data-offer-toggle') === panelId;
      btn.classList.toggle('is-active', isActive);
      btn.classList.toggle('offer-toggle', true);
      btn.setAttribute('aria-expanded', String(isActive));
    });

    const activePanel = offerPanelMap.get(panelId);
    if (activePanel) {
      activePanel.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }

  offerToggleButtons.forEach(btn => {
    btn.classList.add('offer-toggle');
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-offer-toggle');
      if (!target) return;
      showOfferPanel(target);
    });
  });
  document.documentElement.classList.add('offer-panels-ready');
  function handleHashChange(initial = false) {
    const rawHash = location.hash || '';

    if (!rawHash && initial) {
      markActiveLink(currentPageId);
      return;
    }

    const targetId = (rawHash || '#home').slice(1);
    if (pageMap.has(targetId)) {
      showPage(targetId, { updateHash: false, scrollTop: !initial });
    } else if (initial) {
      markActiveLink(currentPageId);
    }
  }

  window.addEventListener('hashchange', () => handleHashChange(false));
  handleHashChange(true);
});
