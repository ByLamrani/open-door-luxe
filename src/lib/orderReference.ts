export const createOrderReference = (randomUuid: () => string = () => crypto.randomUUID()) =>
  `LX-${randomUuid().replace(/-/g, "").toUpperCase()}3`;