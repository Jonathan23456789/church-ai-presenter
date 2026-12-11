// © 2026 Jonathan. All Rights Reserved.
import React from 'react';
import { ChurchlyAgentV2 } from './agent/ChurchlyAgentV2';
import type { BibleTranslationCode, PresentationState, UILanguage } from '../shared/types';

interface ChurchlyAssistantPanelProps {
  lang: UILanguage;
  state?: PresentationState;
  defaultTranslation?: BibleTranslationCode;
}

export const ChurchlyAssistantPanel: React.FC<ChurchlyAssistantPanelProps> = ({
  lang,
  state,
  defaultTranslation = 'SVD',
}) => {
  return (
    <ChurchlyAgentV2
      lang={lang}
      state={state}
      defaultTranslation={defaultTranslation}
    />
  );
};
