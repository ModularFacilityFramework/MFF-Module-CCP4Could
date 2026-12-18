// The text of a refused request: the server's own words, else the plain one.
export function errorText(err) {
  const d = err && err.response && err.response.data;
  return (d && d.error) || (err && err.message) || 'Something went wrong.';
}
