import { z } from 'zod';
import { formats, statuses } from './presentation';
export { formats, statuses, budapestToday, calendarDays } from './presentation';
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const d = new Date(`${value}T12:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  }, 'Choose a valid calendar date.');
export const entrySchema = z
  .object({
    title: z.string().trim().min(1).max(140),
    // null = an unscheduled idea, kept until it gets a date.
    date: dateSchema.nullable(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    format: z.enum(formats),
    status: z.enum(statuses),
    optional: z.boolean(),
    notes: z.string().max(6000),
    caption: z.string().max(6000),
    link: z
      .string()
      .max(2000)
      .refine((v) => {
        if (!v) return true;
        try {
          return ['https:', 'http:'].includes(new URL(v).protocol);
        } catch {
          return false;
        }
      }, 'Use an http(s) link or leave it empty.'),
    duration: z.number().int().positive().max(86400).nullable(),
  })
  .strict();
export type EntryInput = z.infer<typeof entrySchema>;
export type Entry = EntryInput & {
  id: string;
  version: number;
  updatedAt: string;
};
export const updateSchema = z
  .object({
    id: z.string().min(1).max(100),
    version: z.number().int().positive(),
    changes: entrySchema
      .partial()
      .refine((v) => Object.keys(v).length > 0, 'Provide a change.'),
  })
  .strict();
export const deleteSchema = z
  .object({
    id: z.string().min(1).max(100),
    version: z.number().int().positive(),
  })
  .strict();
export const initialEntries: (EntryInput & { id: string })[] = [
  {
    id: 'visual-nov27',
    title: '75 seconds of your visual',
    date: '2026-11-27',
    time: '19:00',
    format: 'Reel',
    status: 'Ready',
    optional: false,
    duration: 75,
    notes:
      'Your existing visual. Preview it with sound and check the cover and caption. Keep the full 75 seconds if the piece holds together. Identify the music if applicable. 19:00 is a convenient starting time, not an audience-tested optimum.',
    caption: '',
    link: '',
  },
  {
    id: 'photo-dec01',
    title: 'Something you noticed',
    date: '2026-12-01',
    time: '19:00',
    format: 'Photo',
    status: 'Idea',
    optional: true,
    duration: null,
    notes:
      'One existing photograph: a reflection, texture, light, or familiar place. Add a truthful sentence. Skip this if the week is full.',
    caption: '',
    link: '',
  },
  {
    id: 'recommendation-dec03',
    title: 'A track worth passing on',
    date: '2026-12-03',
    time: '19:00',
    format: 'Story',
    status: 'Planned',
    optional: false,
    duration: null,
    notes:
      "Your music recommendation for next week. Share the artist's official post or listening link; tag them and add one specific sentence about what you like. One or two frames is enough.",
    caption: '',
    link: '',
  },
  {
    id: 'photo-dec08',
    title: 'A photograph from your week',
    date: '2026-12-08',
    time: '19:00',
    format: 'Photo',
    status: 'Idea',
    optional: true,
    duration: null,
    notes:
      'Use something already in your camera roll. A single image is enough; no filming session needed.',
    caption: '',
    link: '',
  },
  {
    id: 'visual-dec11',
    title: 'Another view of the visual',
    date: '2026-12-11',
    time: '19:00',
    format: 'Reel',
    status: 'Idea',
    optional: true,
    duration: null,
    notes:
      'Only if an easy, distinct variation already exists. Reuse your visual system and existing music. Replace with a still or skip rather than start a new production.',
    caption: '',
    link: '',
  },
  {
    id: 'photo-dec15',
    title: 'Original image / processed still',
    date: '2026-12-15',
    time: '19:00',
    format: 'Carousel',
    status: 'Idea',
    optional: true,
    duration: null,
    notes:
      'Show the source photo and a still from your visual. One sentence about the visual choice. A single photo also works.',
    caption: '',
    link: '',
  },
  {
    id: 'recommendation-dec17',
    title: 'What you’re listening to',
    date: '2026-12-17',
    time: '19:00',
    format: 'Story',
    status: 'Idea',
    optional: true,
    duration: null,
    notes:
      'One genuine recommendation, with artist credit and an official listening link. No need to research a list just for a post.',
    caption: '',
    link: '',
  },
];
