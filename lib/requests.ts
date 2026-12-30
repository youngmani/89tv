/**
 * Counts the requests something waits for, and reports how much of them is done (0 to 1) each time that changes. It's
 * null while it isn't known yet how many there will be, or if there's only one.
 */
export function countRequests(report: (progress: number | null) => void) {
  let done = 0;
  let total = 0;
  /** What has yet to say how many requests it adds: the caller itself, and paged requests before their first page. */
  let unknown = 1;
  const update = () => report(unknown || total < 2 ? null : done / total);
  update(); // clears what an earlier count reported

  /** Counts one more request, possibly before it's sent. Call what it returns when it's done. */
  const add = () => {
    total++;
    update();
    return () => {
      done++;
      update();
    };
  };

  return {
    add,
    track<T>(request: Promise<T>): Promise<T> {
      return request.finally(add());
    },
    /** For something that takes a request per page, and only knows how many from the first: pass this as its `onPage`. */
    pages() {
      unknown++;
      return (page: number, pageCount: number) => {
        if (page === 1) {
          unknown--;
          total += pageCount;
        }
        done++;
        update();
      };
    },
    /** Call once nothing more will be added. */
    allAdded() {
      unknown--;
      update();
    },
  };
}
