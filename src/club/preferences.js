export const interfaceThemes = Object.freeze({
  air: '晴空航邮',
  night: '午夜机库',
  berry: '落日莓果',
});
export const defaultTheme = 'air';
export const typefaces = Object.freeze({ system:'系统无衬线', serif:'人文衬线', mono:'等宽字体' });
export const typeDefaults = Object.freeze({ face:'system', scale:1, spacing:0 });
export const typeRanges = Object.freeze({ scale:[.9,1.3,.05], spacing:[0,2,.25] });
export const homeScenes = Object.freeze({ sunset: '落日航展', hangar: '午夜机库' });
export const defaultHomeScene = 'sunset';
export const lightingModes = Object.freeze({ auto:'自动', basic:'基础', classic:'海风原色（V13）', cinema:'电影', ultra:'极致' });

export const controlDefaults = Object.freeze({
  deadzone: .15,
  flightSensitivity: 1,
  lookSensitivity: 1,
  invertY: false,
  rumble: .45,
  flightHints: true,
  desktopHints: true,
});

export const controlRanges = Object.freeze({
  deadzone: [.06, .5, .01],
  flightSensitivity: [.3, 2, .05],
  lookSensitivity: [.3, 2, .05],
  rumble: [0, 1, .05],
});

export const audioDefaults = Object.freeze({
  master: .65, engine: .34, environment: .35, combat: .75, character: .65, ui: .62,
});
