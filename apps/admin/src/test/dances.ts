import type { DanceTempo } from '@ffd-connect/shared';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import dances from '../../../backend/test/fixtures/dances.json';

/** The ten sport dances, as the backend migration inserts them. */
export const SPORT_DANCES: DanceTempo[] = dances;

/** GET /disciplines with the ten sport dances, standards first. */
export const mockDances = () =>
  vi.spyOn(sdk, 'disciplinesControllerGetCatalog').mockResolvedValue({
    data: {
      domains: [
        {
          code: 'LATINES_STANDARDS',
          label: 'Latines & standards',
          capabilities: ['TEMPO_PLAYER'],
          disciplines: [
            { code: 'STANDARD', label: 'Danses standards', aliases: [], dances },
            { code: 'TEN_DANCE', label: '10 danses', aliases: [], dances: [] },
          ],
        },
      ],
    },
    error: undefined,
  } as never);
