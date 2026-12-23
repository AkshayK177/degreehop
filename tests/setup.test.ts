import appConfig from '../app.json';

describe('app.json', () => {
  // Catches the app being renamed or its capitalization changing.
  it('names the app Degreehop', () => {
    expect(appConfig.expo.name).toBe('Degreehop');
  });

  // Catches the website export being switched away from static files.
  it('exports the website as static files', () => {
    expect(appConfig.expo.web.output).toBe('static');
  });
});
