import React from 'react';
import { AudienceDisplay } from '../components/AudienceDisplay';

export const ProjectorPage: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const channel = params.get('channel') === 'secondary' ? 'secondary' : 'primary';
  return <AudienceDisplay channel={channel} />;
};
