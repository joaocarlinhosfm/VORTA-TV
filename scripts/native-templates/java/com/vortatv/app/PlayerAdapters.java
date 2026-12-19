package com.vortatv.app;

import android.graphics.Color;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;
import java.util.List;

public final class PlayerAdapters {
    private static final int COLOR_ACCENT = Color.parseColor("#C8FF32");
    private static final int COLOR_TEXT = Color.parseColor("#F5F7FA");
    private static final int COLOR_MUTED = Color.parseColor("#9AA3B0");

    public static final class ChannelItem {
        public final String id;
        public final String name;
        public final String url;
        public final String epgNow;
        public ChannelItem(String id, String name, String url, String epgNow) {
            this.id = id; this.name = name; this.url = url; this.epgNow = epgNow;
        }
    }

    public static final class SheetRow {
        public final String id;
        public final String title;
        public final String badge;
        public SheetRow(String id, String title, String badge) {
            this.id = id; this.title = title; this.badge = badge;
        }
    }

    public interface OnChannelClick { void onClick(ChannelItem item, int position); }
    public interface OnSheetClick { void onClick(SheetRow row, int position); }

    public static final class ChannelDrawerAdapter extends RecyclerView.Adapter<ChannelDrawerAdapter.VH> {
        private final List<ChannelItem> items;
        private String activeChannelId;
        private final OnChannelClick listener;

        public ChannelDrawerAdapter(List<ChannelItem> items, String activeChannelId, OnChannelClick listener) {
            this.items = items; this.activeChannelId = activeChannelId; this.listener = listener;
        }

        public void setActiveChannelId(String id) { this.activeChannelId = id; notifyDataSetChanged(); }

        @NonNull @Override
        public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            return new VH(LayoutInflater.from(parent.getContext()).inflate(R.layout.item_player_channel, parent, false));
        }

        @Override
        public void onBindViewHolder(@NonNull VH holder, int position) {
            ChannelItem item = items.get(position);
            boolean active = item.id != null && item.id.equals(activeChannelId);
            holder.name.setText(item.name);
            holder.name.setTextColor(active ? COLOR_ACCENT : COLOR_TEXT);
            holder.epg.setText(item.epgNow == null || item.epgNow.isEmpty() ? "Em direto" : item.epgNow);
            holder.epg.setTextColor(COLOR_MUTED);
            holder.itemView.setOnClickListener(v -> listener.onClick(item, position));
        }

        @Override public int getItemCount() { return items.size(); }

        static final class VH extends RecyclerView.ViewHolder {
            final TextView name;
            final TextView epg;
            VH(@NonNull View itemView) {
                super(itemView);
                name = itemView.findViewById(R.id.item_ch_name);
                epg = itemView.findViewById(R.id.item_ch_epg);
            }
        }
    }

    public static final class SheetListAdapter extends RecyclerView.Adapter<SheetListAdapter.VH> {
        private final List<SheetRow> rows;
        private final OnSheetClick listener;

        public SheetListAdapter(List<SheetRow> rows, OnSheetClick listener) {
            this.rows = rows; this.listener = listener;
        }

        @NonNull @Override
        public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            return new VH(LayoutInflater.from(parent.getContext()).inflate(R.layout.item_player_sheet_row, parent, false));
        }

        @Override
        public void onBindViewHolder(@NonNull VH holder, int position) {
            SheetRow row = rows.get(position);
            holder.title.setText(row.title);
            holder.badge.setText(row.badge == null ? "" : row.badge);
            holder.itemView.setOnClickListener(v -> listener.onClick(row, position));
        }

        @Override public int getItemCount() { return rows.size(); }

        static final class VH extends RecyclerView.ViewHolder {
            final TextView title;
            final TextView badge;
            VH(@NonNull View itemView) {
                super(itemView);
                title = itemView.findViewById(R.id.sheet_row_title);
                badge = itemView.findViewById(R.id.sheet_row_badge);
            }
        }
    }
}
