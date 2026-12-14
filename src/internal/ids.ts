let componentId = 0;

export const nextComponentId = (): string => `h${++componentId}`;

export const resetComponentIds = (): void => {
  componentId = 0;
};
