import Link from "next/link";
import { useState } from "react";
import { groups } from "@/components/Growth2/catalog";
import styles from "@/components/Growth2/Console.module.scss";

export default function Growth2Index() {
  const [search, setSearch] = useState("");
  const matches = groups.filter((f) =>
    [f.title, f.slug, f.id]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  return (
    <main className={styles.wrap}>
      <h1>Growth2 configurations</h1>
      <p>
        Prepare and review experiment inputs by feature. Each feature shows
        whether its execution service is installed.
      </p>
      <label>
        Find a feature
        <input
          className={styles.search}
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <p role="status">
        {matches.length} of {groups.length} features
      </p>
      <div className={styles.catalog}>
        {matches.map((f) => (
          <Link
            key={f.id}
            className={styles.card}
            href={"/growth2/batch-" + f.batch + "?feature=" + f.slug}
          >
            <small>
              {f.id} · Batch {f.batch}
            </small>
            <strong>{f.title}</strong>
          </Link>
        ))}
      </div>
    </main>
  );
}
