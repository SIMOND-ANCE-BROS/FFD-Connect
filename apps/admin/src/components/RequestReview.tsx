import { Badge, Box, Grid, Group, Stack } from '@mantine/core';
import { type ReactNode, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { cameFromDecision } from '../lib/useOpenNextRequest';
import { BackToList } from './BackToList';
import { PageHeader } from './PageHeader';

interface Props {
  listPath: string;
  search: string;
  title: string;
  badge: { label: string; color: string };
  /** Line under the title: when it was sent, link to the person's record. */
  meta: ReactNode;
  /** Left side: what has to be checked. */
  document: ReactNode;
  /** Right side: what the app knows, then the decision. */
  children: ReactNode;
}

/**
 * One request to decide on (#1419): the document and the decision side by
 * side, the decision staying in view while a long document scrolls. On a phone
 * the document comes first.
 */
export function RequestReview({ listPath, search, title, badge, meta, document, children }: Props) {
  const heading = useRef<HTMLDivElement>(null);
  const advanced = cameFromDecision(useLocation().state);
  // The previous request left with its focused button: start again from the
  // name of this one, for keyboards and screen readers.
  useEffect(() => {
    if (advanced) heading.current?.focus();
  }, [advanced]);

  return (
    <Stack>
      <BackToList listPath={listPath} search={search} />
      <Stack gap={4}>
        <Box ref={heading} tabIndex={-1} style={{ outline: 'none' }}>
          <PageHeader
            title={title}
            badges={
              <Badge size="lg" variant="light" color={badge.color}>
                {badge.label}
              </Badge>
            }
          />
        </Box>
        <Group gap="md">{meta}</Group>
      </Stack>
      <Grid gutter={{ base: 'md', md: 'lg' }}>
        <Grid.Col span={{ base: 12, md: 7 }}>{document}</Grid.Col>
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Stack className="app-review-side">{children}</Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
