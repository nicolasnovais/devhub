export type CoreStage = { rings: number; lit: number; light: number; cyanStrip: boolean; secondStrip: boolean; crown: boolean };

const stage = (rings: number, lit: number, light: number, cyanStrip = false, secondStrip = false, crown = false): CoreStage => ({ rings, lit, light, cyanStrip, secondStrip, crown });

/** One stage per rank, from Novato to Dono da Rua. */
export const CORE_STAGES: CoreStage[] = [
  stage(3, 60, 5),
  stage(3, 160, 5.5),
  stage(4, 260, 6),
  stage(4, 360, 6.5, true),
  stage(5, 460, 7, true),
  stage(5, 560, 8, true, true),
  stage(6, 660, 9, true, true),
  stage(6, 760, 10, true, true, true),
];
