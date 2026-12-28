export function splitOrderCode(code: string) {
  const match = /^(\d{8}-)(\d{4})$/.exec(code);
  return match ? { prefix: '#' + match[1], number: match[2] } : { prefix: '', number: '#' + code };
}
