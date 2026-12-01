<?php 
// DB credentials.
define('DB_HOST','localhost');
define('DB_USER','root');
define('DB_PASS','');
define('DB_NAME','bbdms');
// Establish database connection.
try
{
$dbh = new PDO("mysql:host=".DB_HOST.";dbname=".DB_NAME,DB_USER, DB_PASS,array(PDO::MYSQL_ATTR_INIT_COMMAND => "SET NAMES 'utf8'"));
}
catch (PDOException $e)
{
http_response_code(500);
if (defined('BBDMS_API_REQUEST')) {
    header('Content-Type: application/json; charset=utf-8');
    exit(json_encode(array('ok' => false, 'error' => 'The request could not be completed.')));
}
exit("Database connection failed.");
}
?>