/** Folders a Terminal session has but a Finder launch does not (ffmpeg, Homebrew tools, user installs). */
export function withToolPaths(path: string | undefined, home: string): string {
  const current = (path ?? "").split(":").filter(Boolean);
  const extra = ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", `${home}/.local/bin`,
    "/usr/bin", "/bin", "/usr/sbin", "/sbin"];
  return [...current, ...extra.filter((p) => !current.includes(p))].join(":");
}
