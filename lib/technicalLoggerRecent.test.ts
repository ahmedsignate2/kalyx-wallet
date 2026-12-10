import { technicalLogger } from './technicalLogger';

describe('erreurs récentes', () => {
  it('une erreur ancienne ne fait plus proposer le support', () => {
    technicalLogger.clear();
    technicalLogger.log('SYS', 'Échec de chargement', undefined, true);
    const now = Date.now();
    expect(technicalLogger.hasRecentErrors(15 * 60_000, now)).toBe(true);
    expect(technicalLogger.hasRecentErrors(15 * 60_000, now + 16 * 60_000)).toBe(false);
    technicalLogger.clear();
    expect(technicalLogger.hasRecentErrors()).toBe(false);
  });
});
