import React from 'react';
import { Collapse } from '../../../components/Collapse';
import Button from '../../../components/Button';

interface LinkAuthenticationSectionProps {
  handlePresentVerification: () => void;
  isAuthorizing: boolean;
}

export function LinkAuthenticationSection({
  handlePresentVerification,
  isAuthorizing,
}: LinkAuthenticationSectionProps) {
  return (
    <Collapse title="Link Authentication" initialExpanded={true}>
      <Button
        title={
          isAuthorizing
            ? 'Authenticating...'
            : 'Create Auth Intent & Authenticate'
        }
        disabled={isAuthorizing}
        onPress={handlePresentVerification}
        variant="primary"
      />
    </Collapse>
  );
}
