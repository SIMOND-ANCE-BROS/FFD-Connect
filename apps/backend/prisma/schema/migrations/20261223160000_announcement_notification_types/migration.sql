-- Types de notification des annonces : fédération (#648) et club (#646).
--
-- Migration STRICTEMENT ADDITIVE (ADR-0017 — déploiement single-revision avec
-- rollback automatique), et livrée SEULE : aucun code de cette révision
-- n'écrit ces valeurs. La révision qui les émet ne part qu'une fois celle-ci
-- déployée, si bien qu'un rollback de l'émetteur retombe sur une image dont le
-- client Prisma les connaît déjà (cf. « Limite connue — valeurs d'enum
-- ajoutées » dans docs/exploitation/deploiement-azure.md).
--
-- Les valeurs ne sont pas utilisées dans cette même transaction (contrainte
-- PostgreSQL sur ADD VALUE).

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'FEDERATION_ANNOUNCEMENT' BEFORE 'DIAGNOSTIC_TEST';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'CLUB_ANNOUNCEMENT' BEFORE 'DIAGNOSTIC_TEST';
