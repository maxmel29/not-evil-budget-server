package io.github.maxmel29.budget;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.util.Iterator;
import org.json.JSONException;
import org.json.JSONObject;

/** All data as JSON documents by path, as in server.py. */
class Storage extends SQLiteOpenHelper {
    Storage(Context context) {
        super(context, "budget.db", null, 1);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE docs(path TEXT PRIMARY KEY, data TEXT NOT NULL)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int from, int to) {}

    String read() {
        StringBuilder json = new StringBuilder("{");
        try (Cursor row = getReadableDatabase().rawQuery("SELECT path, data FROM docs", null)) {
            while (row.moveToNext()) {
                if (json.length() > 1) json.append(',');
                json.append(JSONObject.quote(row.getString(0))).append(':').append(row.getString(1));
            }
        }
        return json.append('}').toString();
    }

    /** Saves all documents or none. null deletes. */
    void write(String changes) throws JSONException {
        JSONObject docs = new JSONObject(changes);
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (Iterator<String> paths = docs.keys(); paths.hasNext(); ) {
                String path = paths.next();
                if (docs.isNull(path)) db.execSQL("DELETE FROM docs WHERE path = ?", new Object[] {path});
                else db.execSQL("INSERT OR REPLACE INTO docs VALUES(?, ?)", new Object[] {path, docs.getString(path)});
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    void clear() {
        getWritableDatabase().execSQL("DELETE FROM docs");
    }
}
