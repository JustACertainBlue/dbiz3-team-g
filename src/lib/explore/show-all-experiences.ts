// "Xem tất cả trải nghiệm ›" of screens 24 and 30 lists nothing more unless the workshop has more experiences than the 3 cards shown.
export const LISTED_EXPERIENCES = 3
export const showAllExperiences = (count: number): boolean => count > LISTED_EXPERIENCES
