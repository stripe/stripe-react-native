const { spawnSync } = require('child_process');
const path = require('path');

describe('stripe_spm_link', () => {
  it('drops the duplicate objects and removes the filtered file list', () => {
    const result = spawnSync(
      'bash',
      [path.join(__dirname, 'stripe_spm_link.test.sh')],
      { encoding: 'utf8' }
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });
});
