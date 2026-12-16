package db.migration;

import com.jdsnack.agentinbox.DeadlineParser;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

import java.sql.Connection;
import java.sql.Date;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * V10에서 추가한 {@code deadline_date}를 기존 공고에 채운다(#510).
 *
 * <p>인입 때와 같은 규칙({@link DeadlineParser})을 쓰려고 SQL 대신 자바 마이그레이션으로 둔다.
 * H2와 PostgreSQL의 정규식 함수가 달라 SQL 한 벌로는 같은 결과를 보장할 수 없다. 연도가 없는
 * 마감일은 그 공고를 받은 시각(한국 시각)의 해로 채운다.
 */
public class V10_1__backfill_deadline_date extends BaseJavaMigration {

    private record Row(String postingId, String deadline, LocalDate receivedOn) {
    }

    @Override
    public void migrate(Context context) throws Exception {
        Connection connection = context.getConnection();
        List<Row> rows = readRows(connection);
        try (PreparedStatement update = connection.prepareStatement(
                "UPDATE agent_job_posting SET deadline_date = ? WHERE posting_id = ?")) {
            for (Row row : rows) {
                Date parsed = toSqlDate(DeadlineParser.parse(row.deadline(), row.receivedOn()));
                if (parsed == null) {
                    continue;
                }
                update.setDate(1, parsed);
                update.setString(2, row.postingId());
                update.addBatch();
            }
            update.executeBatch();
        }
    }

    private List<Row> readRows(Connection connection) throws Exception {
        List<Row> rows = new ArrayList<>();
        try (Statement statement = connection.createStatement();
             ResultSet resultSet = statement.executeQuery(
                     "SELECT posting_id, deadline, created_at FROM agent_job_posting "
                             + "WHERE deadline IS NOT NULL AND deadline_date IS NULL")) {
            while (resultSet.next()) {
                Timestamp createdAt = resultSet.getTimestamp("created_at");
                rows.add(new Row(
                        resultSet.getString("posting_id"),
                        resultSet.getString("deadline"),
                        createdAt == null ? null : createdAt.toInstant().atZone(DeadlineParser.SERVICE_ZONE).toLocalDate()
                ));
            }
        }
        return rows;
    }

    private static Date toSqlDate(LocalDate date) {
        return date == null ? null : Date.valueOf(date);
    }
}
