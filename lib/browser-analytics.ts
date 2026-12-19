export function analyticsAllowed() {
  try {
    return localStorage.getItem("urlsy.analytics") === "yes";
  } catch {
    return false;
  }
}
