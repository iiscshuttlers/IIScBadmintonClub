export type UnifiedGalleryItem = {
  id: number;
  title: string;
  category: string;
  subfolder: string;
  path: string;
  url?: string;
  loader?: () => Promise<{ default: string }>;
};

export const formatText = (text: string) =>
  text.replace(/[-_]/g, " ").replace(/\//g, " > ").replace(/\b\w/g, (c) => c.toUpperCase());
