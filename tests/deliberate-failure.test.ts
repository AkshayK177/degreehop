// Temporary: proves that a failing test turns the pull request red (WAY-2).
it('fails on purpose', () => {
  expect(1 + 1).toBe(3);
});
