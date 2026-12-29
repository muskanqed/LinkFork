"use client";

import React, { useState, useEffect } from "react";
import { ApiError } from "@/lib/api";
import { useDeleteUrl } from "@/hooks/useUrls";
import { formatShortUrl, UrlItem } from "@/lib/urls-api";
import styles from "./url-modals.module.css";

interface DeleteUrlModalProps {
  isOpen: boolean;
  url: UrlItem | null;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

function getDeleteErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
        return err.message || "Invalid URL ID format. Unable to delete link.";
      case 401:
        return "Your session has expired. Please sign in again to delete this link.";
      case 403:
        return err.message || "You do not have permission to delete this link.";
      case 404:
        return "This link was not found or has already been deleted.";
      default:
        return err.message || "Failed to delete URL.";
    }
  }
  return err instanceof Error ? err.message : "Failed to delete URL.";
}

export function DeleteUrlModal({
  isOpen,
  url,
  onClose,
  onSuccess,
}: DeleteUrlModalProps) {
  const [error, setError] = useState<string | null>(null);
  const deleteMutation = useDeleteUrl();

  useEffect(() => {
    if (isOpen) {
      setError(null);
    }
  }, [isOpen, url?.id]);

  if (!isOpen || !url) return null;

  const shortUrl = formatShortUrl(url.shortCode);

  const handleDelete = async () => {
    setError(null);
    try {
      await deleteMutation.mutateAsync(url.id);
      const message = `Deleted ${shortUrl} successfully.`;
      onSuccess?.(message);
      onClose();
    } catch (err: unknown) {
      setError(getDeleteErrorMessage(err));
    }
  };

  return (
    <div className={styles.modalOverlay} onClick={onClose}>
      <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
        <h3 className={styles.modalTitle}>Delete Short Link</h3>
        <p className={styles.modalDesc}>
          Are you sure you want to delete <strong>{shortUrl}</strong>? This will permanently remove the short link and redirect. This action cannot be undone.
        </p>

        {error && (
          <p className={styles.modalError} role="alert">
            {error}
          </p>
        )}

        <div className={styles.modalActions}>
          <button
            type="button"
            className={styles.modalCancel}
            onClick={onClose}
            disabled={deleteMutation.isPending}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.modalConfirm} ${styles.modalDanger}`}
            onClick={handleDelete}
            disabled={deleteMutation.isPending}
          >
            {deleteMutation.isPending ? "Deleting…" : "Delete link"}
          </button>
        </div>
      </div>
    </div>
  );
}
