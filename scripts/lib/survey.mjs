const BUILT_IN = /^\*|[*?[\]]/;
export function manifestEntryFromSurvey(identity, files) {
  const real = files.filter((file) => !BUILT_IN.test(file.path));
  const builtIns = files.filter((file) => BUILT_IN.test(file.path));
  const measured = real.filter((file) => typeof file.seconds === "number" && Number.isFinite(file.seconds) && file.seconds > 0);
  const durationSeconds = measured.length > 0 ? Math.max(...measured.map((file) => file.seconds)) : undefined;
  return {
    entry: {
      id: identity.id,
      name: identity.name,
      licence: identity.licence,
      ...(identity.attribution ? { attribution: identity.attribution } : {}),
      ...(identity.prefix ? { prefix: identity.prefix } : {}),
      ...(identity.repo ? { repo: identity.repo } : {}),
      ...(identity.pin ? { pin: identity.pin } : {}),
      ...(identity.sfz ? { sfz: identity.sfz } : {}),
      ...(identity.needs ? { needs: identity.needs } : {}),
      files: real.map((file) => ({ path: file.path, ...(typeof file.bytes === "number" ? { bytes: file.bytes } : {}), ...(file.sha256 ? { sha256: file.sha256 } : {}) })),
      ...(durationSeconds === undefined ? {} : { durationSeconds }),
    },
    builtIns: builtIns.map((file) => file.path),
  };
}
