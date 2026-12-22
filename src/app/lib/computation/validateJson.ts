export function run({ source }: { source: string }) {
  if (!source) return false;
  try {
    JSON.parse(source);
    return false;
  } catch {
    return true;
  }
}
