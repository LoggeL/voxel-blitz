// Lazy career hydration for the main menu showcase card (#career-menu-preview),
// ARMORY nav badge, and local theme/reticle CSS tokens. Loaded asynchronously
// after /api/bootstrap resolves so shared/career.js & shared/combatmath.js never
// sit on the initial main menu critical path.
import { CAREER_CATALOG, nextGoals, serviceStars, treeNode } from '../../../shared/career.js';
import { applyLocalPresentation } from '../cosmetics/local-presentation.js';
import { SeenStore } from '../ui/armory/seen-store.js';
import { format } from '../ui/armory/armory-model.js';
import { art, bar, node } from '../ui/armory/inspector.js';
import { remainingText } from '../ui/armory/career-path.js';

export function hydrateMenuCareer(profile, { user = null } = {}) {
  if (!profile || typeof document === 'undefined') return;
  const inMatch = document.getElementById('hud')?.classList.contains('hidden') === false;
  if (!inMatch) applyLocalPresentation(profile.equipped);

  const seen = new SeenStore(user?.id || null);
  seen.sync(profile);
  const trackedId = seen.tracked && !profile.owned?.includes(seen.tracked) ? seen.tracked : null;
  const freshIds = (seen.newIds(profile) || []).filter((id) => treeNode(id));

  // Update #career-open new-unlocks badge.
  const open = document.getElementById('career-open');
  if (open) {
    const count = freshIds.length;
    let badge = open.querySelector('.vb-nav-badge');
    if (!badge) {
      badge = node('span', open, '', 'vb-nav-badge');
      badge.setAttribute('aria-hidden', 'true');
    }
    badge.textContent = String(count);
    badge.hidden = count === 0;
    if (count) open.setAttribute('aria-label', `Armory, ${count} new unlock${count === 1 ? '' : 's'}`);
    else open.removeAttribute('aria-label');
  }

  const titleItem = treeNode(profile.equipped?.title) || treeNode('rookie');
  const stars = serviceStars(profile.level);
  const starText = stars ? `★${stars}` : '';

  // Keep the live-match rank chip (#career-badge inside #hud) populated even
  // if the player jumps into a match without ever opening the Armory.
  const hudRoot = document.getElementById('hud') || document.body;
  let badgeEl = document.getElementById('career-badge');
  if (!badgeEl && hudRoot) {
    badgeEl = node('div', hudRoot, '', 'vb-career-badge');
    badgeEl.id = 'career-badge';
    badgeEl.dataset.hudPersist = '';
  }
  if (badgeEl) {
    badgeEl.textContent = `LV ${profile.level} · ${titleItem.name}${starText ? ` ${starText}` : ''}`;
  }

  // Update #career-menu-preview card (identical markup to ProgressionTree.renderMenuPreview).
  const preview = document.getElementById('career-menu-preview');
  if (!preview?.isConnected) return;
  preview.replaceChildren();
  const level = `LEVEL ${profile.level} / ${titleItem.name}`;
  const item = treeNode(trackedId || freshIds[0] || nextGoals(profile)[0]?.id);
  const fresh = !!item && seen.isNew(item.id) && !!profile.owned?.includes(item.id);
  preview.dataset.highlight = fresh ? 'new' : trackedId ? 'tracked' : 'next';

  const thumb = art(preview, item || titleItem, 'thumb', 'vb-career-menu-art');
  thumb.dataset.item = item?.id || titleItem.id;
  const copy = node('span', preview, '', 'vb-career-menu-copy');
  node('span', copy, user ? 'YOUR CAREER' : 'YOUR GUEST CAREER', 'vb-career-kicker');
  node('strong', copy, starText ? `${level} ${starText}` : level, 'vb-career-menu-level');
  const span = profile.nextLevel - profile.levelStart;
  const into = profile.xp - profile.levelStart;
  bar(copy, into, span, `${format(into)} of ${format(span)} XP to level ${profile.level + 1}`, 'vb-armory-bar vb-career-menu-bar');
  const label = fresh ? 'NEW' : trackedId ? 'TRACKING' : 'NEXT';
  const detail = node('span', copy, item ? `${label}: ${item.name} · ${remainingText(profile, item)}`
    : `ALL ${CAREER_CATALOG.length} UNLOCKS COMPLETE`, 'vb-career-menu-meta');
  preview.title = detail.textContent;
  const baseline = seen.baseline;
  const count = freshIds.length;
  const gained = Number.isFinite(baseline) ? Math.max(0, profile.xp - baseline) : 0;
  if (Number.isFinite(baseline) && (gained || count)) {
    const parts = [
      ...(gained ? [`+${format(gained)} XP`] : []),
      ...(count ? [`${count} NEW UNLOCK${count === 1 ? '' : 'S'}`] : []),
    ];
    node('span', copy, `${parts.join(' · ')} SINCE YOUR LAST VISIT`, 'vb-career-menu-since');
  }
  node('span', preview, 'ARMORY ›', 'vb-career-menu-link');
}
