/** Demoda kayıtlar tarayıcının içindedir; PostgreSQL sürücüsü pakete girmez. */
export const postgres = () => null;
export const isPostgresUrl = () => false;
const none = (): never => {
  throw new Error('Demoda PostgreSQL yoktur');
};
export const openPostgres = none;
export const readPostgres = none;
export const snapshotPostgres = none;
