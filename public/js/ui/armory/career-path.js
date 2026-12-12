// The Career screen browses the same grants as the equip menu. A milestone
// describes when something can be earned, never a promise that it is owned.
import {
  CAREER_CATALOG, KIND_LABELS, MASTERY_TIERS, careerItemState, nextGoals, treeNode,
} from '../../../../shared/career.js';
import { format, levelTrack } from './armory-model.js';

export const LEVEL_REWARDS = CAREER_CATALOG.filter(levelTrack).sort((a, b) => a.level - b.level);
const collections = new Map();
for (const item of LEVEL_REWARDS) {
  if (!item.collection) continue;
  if (!collections.has(item.collection)) collections.set(item.collection, []);
  collections.get(item.collection).push(item);
}
export const COLLECTIONS = [...collections].filter(([, items]) => items.length > 1);

export function rewardLabel(item) {
  return item.name.replace(/ nameplate$/i, '');
}

/** One concise, actionable line for the main menu and the track. */
export function remainingText(profile, item) {
  const state = careerItemState(profile, item);
  if (state.owned && !state.locked) return 'UNLOCKED';
  if (state.blockedByParent) return `NEEDS ${treeNode(item.parent).name.toUpperCase()}`;
  if (state.xpToGo) return `LV ${item.level} · ${format(state.xpToGo)} XP`;
  const gate = state.requirements.find(r => !r.complete);
  if (!gate) return 'UNLOCKS AUTOMATICALLY';
  const unit = item.arsenal ? 'WEAPONS' : item.combatScore ? 'COMBAT SCORE' : 'MASTERY SCORE';
  return `${format(gate.target - gate.current)} ${unit} TO GO`;
}

export function markerLabel(item) {
  if (levelTrack(item)) return String(item.level);
  const tier = MASTERY_TIERS.find(t => t.id === (item.masteryTier || item.arsenal?.tier));
  return tier?.numeral || '★';
}

export function rewardType(item) {
  return item.kind === 'weaponSkin' ? 'FINISH' : KIND_LABELS[item.kind] || item.kind;
}

/** Preserve the review queue on intentional selection until leaving the dialog.
 * A refresh may append grants, or revoke a stale item on account transition. */
export function reviewQueue(profile, earlier, fresh) {
  const owned = new Set(profile?.owned);
  return [...new Set([...earlier, ...fresh])]
    .filter(id => owned.has(id) && treeNode(id) && !treeNode(id).retired);
}

export function defaultReward(profile, trackedId, fresh) {
  const target = trackedId && treeNode(trackedId);
  if (target && !target.retired) return target.id;
  const recent = fresh.find(id => treeNode(id)?.kind && !treeNode(id).retired);
  if (recent) return recent;
  const goals = nextGoals(profile);
  return goals.find(goal => goal.type === 'level')?.id || goals[0]?.id || LEVEL_REWARDS.at(-1).id;
}

/** The active set excludes retired grants, which remain wearable in Loadout. */
export function collected(profile, items = CAREER_CATALOG) {
  const owned = new Set(profile?.owned);
  return items.reduce((count, item) => count + Number(owned.has(item.id)), 0);
}
