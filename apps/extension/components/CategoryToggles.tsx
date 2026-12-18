import {
  RULE_CATEGORIES,
  RULE_CATEGORY_DESCRIPTIONS,
  RULE_CATEGORY_LABELS,
  type ClientRequest,
  type FilterEngineState,
} from '@omnishield/shared';
import { Toggle } from './Toggle';

interface CategoryTogglesProps {
  filterEngine: FilterEngineState;
  busy: boolean;
  send: (request: ClientRequest) => Promise<boolean>;
}

export function CategoryToggles({ filterEngine, busy, send }: CategoryTogglesProps) {
  return (
    <div className="space-y-3">
      {RULE_CATEGORIES.map((category) => (
        <Toggle
          key={category}
          id={`category-${category}`}
          label={RULE_CATEGORY_LABELS[category]}
          description={RULE_CATEGORY_DESCRIPTIONS[category]}
          checked={filterEngine.categories[category]}
          busy={busy}
          onChange={(next) => {
            void send({ type: 'SET_CATEGORY_ENABLED', category, enabled: next });
          }}
        />
      ))}
    </div>
  );
}
