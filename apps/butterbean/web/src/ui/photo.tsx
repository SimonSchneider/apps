import { Photo as Shared, useUploadCounts } from "platform/ui/photo.tsx";
import { useApp } from "./context.tsx";
import { Icon } from "./widgets.tsx";

/** Shows a photo once it's on the screen and on the device. Until then, a blank box. */
export function Photo(props: { id: string; class: string; alt?: string }) {
  return <Shared uploads={useApp().photos} {...props} />;
}

/** A small photo of a recipe, or a quiet picture in its place. */
export function Thumbnail(props: { recipe: { photo: string } | undefined }) {
  const photo = props.recipe?.photo;
  if (photo) return <Photo id={photo} class="thumbnail" />;
  return (
    <div class="thumbnail none">
      <Icon name="recipe" />
    </div>
  );
}

/**
 * In place of a large photo: green, with beans, and the name on it where the
 * tile has room for it. The name is read aloud from below it.
 */
export function BeanTile(props: { title?: string }) {
  return (
    <div class="tile beans" aria-hidden="true">
      {props.title && <span>{props.title}</span>}
    </div>
  );
}

/** How many photos this device still has to fetch from the web or send. */
export const useWaitingPhotos = (): number => useUploadCounts(useApp().photos).waiting;
