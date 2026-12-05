package com.hossam.spendwatch;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import android.content.Context;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The web interface reads and writes the phone database only through these two calls. */
@RunWith(AndroidJUnit4.class)
public class WebBridgeInstrumentedTest {
    private SpendDatabase db;

    @Before public void setup() {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        db = SpendDatabase.getInstance(context);
        db.clearAll();
        db.forgetLearnedMerchants();
        // Other suites may leave the envelope table in any state; own one row.
        boolean present = false;
        for (BudgetEnvelope b : db.getBudgets()) if ("Bridge Test Envelope".equals(b.getName())) present = true;
        if (!present) db.saveBudget(new BudgetEnvelope(0, "Bridge Test Envelope", 100, false, 0, false));
    }

    @After public void cleanup() {
        for (BudgetEnvelope b : db.getBudgets())
            if ("Bridge Test Envelope".equals(b.getName())) db.deleteBudget(b.getId());
        db.clearAll();
        db.forgetLearnedMerchants();
    }

    private JSONArray table(String name) throws Exception {
        return new JSONObject(db.exportStateJson()).getJSONObject("tables").getJSONArray(name);
    }

    @Test public void exportContainsEveryTableAndExistingRows() throws Exception {
        Transaction t = new Transaction();
        t.setAmount(39.95);
        t.setMerchant("TIM HORTONS");
        t.setBankSource("Ruya");
        t.setRawMessage("bridge test");
        assertTrue(db.insertTransaction(t) > 0);
        JSONObject tables = new JSONObject(db.exportStateJson()).getJSONObject("tables");
        for (String name : new String[]{"transactions", "budgets", "recurring_bills", "settings",
                "savings_goals", "cycle_archive", "one_time_commitments", "balance_snapshots",
                "salary_plans", "merchant_category_rules"}) {
            assertNotNull(tables.getJSONArray(name));
        }
        JSONObject row = tables.getJSONArray("transactions").getJSONObject(0);
        assertEquals(39.95, row.getDouble("amount"), 0.001);
        assertEquals("TIM HORTONS", row.getString("merchant"));
        assertEquals(0, row.getInt("is_ignored"));
        assertTrue(tables.getJSONArray("budgets").length() >= 1);
    }

    @Test public void insertUpdateUpsertDeleteAndClearRoundTrip() throws Exception {
        long[] ids = db.applyBridgeOps("["
                + "{\"op\":\"insert\",\"table\":\"transactions\",\"values\":{\"amount\":12.5,"
                + "\"currency\":\"AED\",\"merchant\":\"O'Brien \\\"Cafe\\\"; DROP TABLE budgets;--\","
                + "\"timestamp\":1800000000000,\"bank_source\":\"Manual\",\"raw_message\":\"x\","
                + "\"category\":\"General\",\"transaction_type\":\"card_purchase\",\"is_ignored\":0}},"
                + "{\"op\":\"upsert\",\"table\":\"settings\",\"values\":{\"key\":\"monthly_income\",\"value\":\"8500.00\"}},"
                + "{\"op\":\"upsert\",\"table\":\"merchant_category_rules\",\"values\":{\"bank_key\":\"ruya\","
                + "\"merchant_key\":\"tim hortons\",\"category\":\"Food & Dining\"}}"
                + "]");
        assertTrue(ids[0] > 0);
        assertEquals(1, table("transactions").length());
        assertEquals("O'Brien \"Cafe\"; DROP TABLE budgets;--",
                table("transactions").getJSONObject(0).getString("merchant"));
        assertTrue(table("budgets").length() >= 1);
        assertEquals(8500.0, db.getMonthlyIncome(), 0.001);
        assertEquals("Food & Dining", db.getLearnedCategory("Ruya", "TIM HORTONS"));

        db.applyBridgeOps("[{\"op\":\"update\",\"table\":\"transactions\",\"where\":{\"id\":" + ids[0]
                + "},\"values\":{\"category\":\"Groceries\",\"is_ignored\":1}}]");
        JSONObject row = table("transactions").getJSONObject(0);
        assertEquals("Groceries", row.getString("category"));
        assertEquals(1, row.getInt("is_ignored"));

        db.applyBridgeOps("[{\"op\":\"delete\",\"table\":\"transactions\",\"where\":{\"id\":" + ids[0] + "}},"
                + "{\"op\":\"clear\",\"table\":\"merchant_category_rules\"}]");
        assertEquals(0, table("transactions").length());
        assertEquals(0, db.getLearnedMerchantCount());
    }

    @Test public void aFailingBatchChangesNothing() throws Exception {
        int budgets = table("budgets").length();
        try {
            db.applyBridgeOps("["
                    + "{\"op\":\"clear\",\"table\":\"budgets\"},"
                    + "{\"op\":\"insert\",\"table\":\"transactions\",\"values\":{\"no_such_column\":1}}"
                    + "]");
            fail("An unknown column must be rejected");
        } catch (IllegalArgumentException expected) {
            // The earlier clear in the same batch must be rolled back.
        }
        assertEquals(budgets, table("budgets").length());
    }

    @Test public void unknownTablesAndUnconditionalDeletesAreRejected() throws Exception {
        for (String bad : new String[]{
                "[{\"op\":\"clear\",\"table\":\"sqlite_master\"}]",
                "[{\"op\":\"clear\",\"table\":\"android_metadata\"}]",
                "[{\"op\":\"delete\",\"table\":\"transactions\",\"where\":{}}]",
                "[{\"op\":\"update\",\"table\":\"transactions\",\"where\":{\"id=1 OR 1\":1},\"values\":{\"amount\":1}}]",
                "[{\"op\":\"explode\",\"table\":\"transactions\"}]"}) {
            boolean rejected = false;
            try {
                db.applyBridgeOps(bad);
            } catch (IllegalArgumentException | org.json.JSONException e) {
                rejected = true;
            }
            assertTrue("Must reject: " + bad, rejected);
        }
        assertFalse(table("budgets").length() == 0);
    }

    @Test public void webWrittenDataDrivesTheNativeCalculations() throws Exception {
        long now = System.currentTimeMillis();
        db.applyBridgeOps("[{\"op\":\"insert\",\"table\":\"transactions\",\"values\":{\"amount\":80,"
                + "\"currency\":\"AED\",\"merchant\":\"CARREFOUR\",\"timestamp\":" + now + ","
                + "\"bank_source\":\"Ruya\",\"raw_message\":\"x\",\"category\":\"Groceries\","
                + "\"transaction_type\":\"card_purchase\",\"is_ignored\":0}}]");
        assertEquals(80, db.getSpentForCategoryThisMonth("Groceries"), 0.001);
        assertEquals(80, db.getTotalSpentAedThisMonth(), 0.001);
    }
}
