const release = process.env.DUDU_TEST_RELEASE || 'v14';
export const artifactPath = 'dist/dudu-flight-' + release + '.html';
export const evidenceDir = process.env.DUDU_TEST_EVIDENCE || 'test-results/' + (release === 'v11' ? 'v11.1' : release);
