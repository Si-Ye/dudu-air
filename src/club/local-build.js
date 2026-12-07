export const localRelease = document.querySelector('meta[name="dudu-local-build"]')?.content;
export const localBuild = localRelease === '14' || localRelease === '15';
export const v15Build = localRelease === '15' || localRelease === 'public-15';
