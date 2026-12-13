export const badgeKeys=Object.freeze(["crown", "infinity", "film", "star", "hourglass", "rings", "heart", "lotus", "moon", "feather", "planet", "flame"]);
export const canChooseBadge=row=>row.profile_badges_enabled===true;
export const visibleBadge=row=>canChooseBadge(row)&&badgeKeys.includes(row.profile_badge)?row.profile_badge:null;
