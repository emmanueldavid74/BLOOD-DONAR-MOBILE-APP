<?php
define('BBDMS_API_REQUEST', true);
ini_set('display_errors', '0');
error_reporting(0);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

require_once __DIR__ . '/../includes/config.php';
require_once __DIR__ . '/../includes/password.php';

$dbh->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$dbh->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);

function apiRespond($status, $ok, $value, $isError = false)
{
    http_response_code($status);
    if ($isError) {
        echo json_encode(array('ok' => false, 'error' => $value), JSON_UNESCAPED_UNICODE);
    } else {
        echo json_encode(array('ok' => true, 'data' => $value), JSON_UNESCAPED_UNICODE);
    }
    exit;
}

function apiError($status, $message)
{
    apiRespond($status, false, $message, true);
}

function apiBody()
{
    $raw = file_get_contents('php://input');
    if ($raw !== false && trim($raw) !== '') {
        $contentType = isset($_SERVER['CONTENT_TYPE']) ? strtolower($_SERVER['CONTENT_TYPE']) : '';
        if (strpos($contentType, 'application/json') !== false || $raw[0] === '{' || $raw[0] === '[') {
            $decoded = json_decode($raw, true);
            if (!is_array($decoded)) {
                apiError(400, 'Request body must be valid JSON.');
            }
            return $decoded;
        }
    }
    return $_POST;
}

function apiValue($data, $names, $default = null)
{
    foreach ((array)$names as $name) {
        if (array_key_exists($name, $data)) {
            return $data[$name];
        }
    }
    return $default;
}

function apiString($value, $field, $maxLength, $required = true)
{
    if ($value === null && !$required) {
        return null;
    }
    if (!is_string($value) && !is_numeric($value)) {
        apiError(400, $field . ' is required.');
    }
    $value = trim((string)$value);
    if (($required && $value === '') || strlen($value) > $maxLength) {
        apiError(400, $field . ' is invalid.');
    }
    return $value;
}

function apiId($value, $field = 'id')
{
    if (is_string($value)) {
        $value = trim($value);
    }
    if (!is_scalar($value) || filter_var($value, FILTER_VALIDATE_INT) === false || (int)$value < 1) {
        apiError(400, $field . ' must be a positive integer.');
    }
    return (int)$value;
}

function apiEmail($value, $field = 'email')
{
    $email = apiString($value, $field, 254);
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        apiError(400, $field . ' is invalid.');
    }
    return $email;
}

function apiPassword($value, $field = 'password')
{
    $password = apiString($value, $field, 200);
    if (strlen($password) < 8) {
        apiError(400, $field . ' must be at least 8 characters.');
    }
    return $password;
}

function apiBloodGroup($dbh, $value)
{
    $group = apiString($value, 'bloodGroup', 10);
    $stmt = $dbh->prepare('SELECT BloodGroup FROM tblbloodgroup WHERE BloodGroup = :group LIMIT 1');
    $stmt->execute(array(':group' => $group));
    $canonicalGroup = $stmt->fetchColumn();
    if (!$canonicalGroup) {
        apiError(400, 'bloodGroup is invalid.');
    }
    return $canonicalGroup;
}

function apiDonor($dbh, $id, $includePrivate = true)
{
    $sql = 'SELECT id, FullName AS name, MobileNumber AS mobileNumber, EmailId AS email, Gender AS gender, Age AS age, BloodGroup AS bloodGroup, Address AS address, Message AS message, status, PostingDate AS createdAt FROM tblblooddonars WHERE id = :id';
    $stmt = $dbh->prepare($sql);
    $stmt->execute(array(':id' => $id));
    $donor = $stmt->fetch();
    if (!$donor) {
        apiError(404, 'Donor not found.');
    }
    if (!$includePrivate) {
        unset($donor['mobileNumber'], $donor['email'], $donor['message'], $donor['createdAt']);
    }
    return $donor;
}

function apiAdmin($dbh, $id)
{
    $stmt = $dbh->prepare('SELECT ID AS id, AdminName AS name, UserName AS username, MobileNumber AS mobileNumber, Email AS email, AdminRegdate AS createdAt FROM tbladmin WHERE ID = :id');
    $stmt->execute(array(':id' => $id));
    $admin = $stmt->fetch();
    if (!$admin) {
        apiError(404, 'Administrator not found.');
    }
    return $admin;
}

function apiBearerToken()
{
    $header = '';
    if (isset($_SERVER['HTTP_AUTHORIZATION'])) {
        $header = $_SERVER['HTTP_AUTHORIZATION'];
    } elseif (isset($_SERVER['REDIRECT_HTTP_AUTHORIZATION'])) {
        $header = $_SERVER['REDIRECT_HTTP_AUTHORIZATION'];
    }
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $name => $value) {
            if (strcasecmp($name, 'Authorization') === 0) {
                $header = $value;
                break;
            }
        }
    }
    if (!preg_match('/^Bearer\s+([A-Za-z0-9_-]{40,100})$/i', trim($header), $matches)) {
        apiError(401, 'Authentication required.');
    }
    return $matches[1];
}

function apiAuthenticate($dbh, $role)
{
    $token = apiBearerToken();
    $hash = hash('sha256', $token);
    $stmt = $dbh->prepare('SELECT id, user_id FROM api_access_tokens WHERE token_hash = :hash AND role = :role AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP() LIMIT 1');
    $stmt->execute(array(':hash' => $hash, ':role' => $role));
    $record = $stmt->fetch();
    if (!$record) {
        apiError(401, 'Invalid or expired token.');
    }
    return array('token' => $token, 'tokenId' => (int)$record['id'], 'userId' => (int)$record['user_id']);
}

function apiAuthenticateAny($dbh)
{
    $token = apiBearerToken();
    $stmt = $dbh->prepare('SELECT role FROM api_access_tokens WHERE token_hash = :hash AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP() LIMIT 1');
    $stmt->execute(array(':hash' => hash('sha256', $token)));
    $role = $stmt->fetchColumn();
    if (!in_array($role, array('donor', 'admin'), true)) {
        apiError(401, 'Invalid or expired token.');
    }
    $auth = apiAuthenticate($dbh, $role);
    $auth['role'] = $role;
    return $auth;
}

function apiIssueToken($dbh, $role, $userId)
{
    $token = rtrim(strtr(base64_encode(random_bytes(48)), '+/', '-_'), '=');
    $hash = hash('sha256', $token);
    $stmt = $dbh->prepare('INSERT INTO api_access_tokens (role, user_id, token_hash, expires_at) VALUES (:role, :user_id, :hash, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 DAY))');
    $stmt->execute(array(':role' => $role, ':user_id' => $userId, ':hash' => $hash));
    return $token;
}

function apiRequireMethod($method, $allowed)
{
    if (!in_array($method, $allowed, true)) {
        header('Allow: ' . implode(', ', $allowed));
        apiError(405, 'Method not allowed.');
    }
}

function apiUpdateProfile($dbh, $role, $userId, $input)
{
    if ($role === 'donor') {
        $fields = array(
            'name' => array('FullName', 100),
            'mobileNumber' => array('MobileNumber', 30),
            'age' => array('Age', 3),
            'gender' => array('Gender', 20),
            'bloodGroup' => array('BloodGroup', 10),
            'address' => array('Address', 255),
            'message' => array('Message', 500)
        );
        $tableId = 'id';
    } else {
        $fields = array(
            'name' => array('AdminName', 100),
            'mobileNumber' => array('MobileNumber', 30),
            'email' => array('Email', 254)
        );
        $tableId = 'ID';
    }
    $sets = array();
    $params = array(':id' => $userId);
    foreach ($fields as $key => $field) {
        if (array_key_exists($key, $input)) {
            $value = apiString($input[$key], $key, $field[1]);
            if ($key === 'age' && (!ctype_digit($value) || (int)$value < 18 || (int)$value > 120)) {
                apiError(400, 'age must be between 18 and 120.');
            }
            if ($key === 'gender') {
                if (!in_array(strtolower($value), array('male', 'female'), true)) {
                    apiError(400, 'gender is invalid.');
                }
                $value = ucfirst(strtolower($value));
            }
            if ($key === 'bloodGroup') {
                $value = apiBloodGroup($dbh, $value);
            }
            if ($key === 'email') {
                $value = apiEmail($value);
            }
            $sets[] = '`' . $field[0] . '` = :' . $key;
            $params[':' . $key] = $value;
        }
    }
    if (!$sets) {
        apiError(400, 'At least one profile field is required.');
    }
    $sql = 'UPDATE ' . ($role === 'donor' ? 'tblblooddonars' : 'tbladmin') . ' SET ' . implode(', ', $sets) . ' WHERE `' . $tableId . '` = :id';
    $stmt = $dbh->prepare($sql);
    $stmt->execute($params);
    return $role === 'donor' ? apiDonor($dbh, $userId) : apiAdmin($dbh, $userId);
}

function apiCreateDonor($dbh, $input, $withPassword)
{
    $fullName = apiString(apiValue($input, array('name', 'fullName', 'fullname', 'FullName')), 'name', 100);
    $mobile = apiString(apiValue($input, array('mobileNumber', 'mobile', 'MobileNumber')), 'mobileNumber', 30);
    $email = apiEmail(apiValue($input, array('email', 'emailId', 'EmailId')));
    $ageValue = apiString(apiValue($input, array('age', 'Age')), 'age', 3);
    if (!ctype_digit($ageValue) || (int)$ageValue < 18 || (int)$ageValue > 120) {
        apiError(400, 'age must be between 18 and 120.');
    }
    $gender = apiString(apiValue($input, array('gender', 'Gender')), 'gender', 20);
    if (!in_array(strtolower($gender), array('male', 'female'), true)) {
        apiError(400, 'gender is invalid.');
    }
    $gender = ucfirst(strtolower($gender));
    $group = apiBloodGroup($dbh, apiValue($input, array('bloodGroup', 'bloodgroup', 'BloodGroup')));
    $address = apiString(apiValue($input, array('address', 'Address')), 'address', 255);
    $message = apiString(apiValue($input, array('message', 'Message'), ''), 'message', 500, false);

    $check = $dbh->prepare('SELECT id FROM tblblooddonars WHERE EmailId = :email LIMIT 1');
    $check->execute(array(':email' => $email));
    if ($check->fetchColumn()) {
        apiError(409, 'Email is already registered.');
    }

    if ($withPassword) {
        $password = apiPassword(apiValue($input, array('password')));
        $stmt = $dbh->prepare('INSERT INTO tblblooddonars (FullName, MobileNumber, EmailId, Gender, Age, BloodGroup, Address, Message, status, Password) VALUES (:name, :mobile, :email, :gender, :age, :group, :address, :message, 1, :password)');
        $stmt->execute(array(':name' => $fullName, ':mobile' => $mobile, ':email' => $email, ':gender' => $gender, ':age' => $ageValue, ':group' => $group, ':address' => $address, ':message' => $message, ':password' => bbdmsPasswordHash($password)));
    } else {
        $stmt = $dbh->prepare('INSERT INTO tblblooddonars (FullName, MobileNumber, EmailId, Gender, Age, BloodGroup, Address, Message, status) VALUES (:name, :mobile, :email, :gender, :age, :group, :address, :message, 1)');
        $stmt->execute(array(':name' => $fullName, ':mobile' => $mobile, ':email' => $email, ':gender' => $gender, ':age' => $ageValue, ':group' => $group, ':address' => $address, ':message' => $message));
    }
    return (int)$dbh->lastInsertId();
}

function apiDonorLogin($dbh, $input)
{
    $email = apiEmail(apiValue($input, array('email', 'emailId')));
    $password = apiString(apiValue($input, array('password')), 'password', 200);
    $stmt = $dbh->prepare('SELECT id, Password, status FROM tblblooddonars WHERE EmailId = :email LIMIT 1');
    $stmt->execute(array(':email' => $email));
    $row = $stmt->fetch();
    if (!$row || !bbdmsPasswordVerify($password, $row['Password']) || (int)$row['status'] !== 1) {
        apiError(401, 'Invalid credentials.');
    }
    if (bbdmsPasswordNeedsRehash($row['Password'])) {
        $rehash = $dbh->prepare('UPDATE tblblooddonars SET Password = :password WHERE id = :id');
        $rehash->execute(array(':password' => bbdmsPasswordHash($password), ':id' => $row['id']));
    }
    $id = (int)$row['id'];
    return array('token' => apiIssueToken($dbh, 'donor', $id), 'role' => 'donor', 'user' => apiDonor($dbh, $id));
}

function apiAdminLogin($dbh, $input)
{
    $username = apiString(apiValue($input, array('username', 'userName')), 'username', 100);
    $password = apiString(apiValue($input, array('password')), 'password', 200);
    $stmt = $dbh->prepare('SELECT ID, Password FROM tbladmin WHERE UserName = :username LIMIT 1');
    $stmt->execute(array(':username' => $username));
    $row = $stmt->fetch();
    if (!$row || !bbdmsPasswordVerify($password, $row['Password'])) {
        apiError(401, 'Invalid credentials.');
    }
    if (bbdmsPasswordNeedsRehash($row['Password'])) {
        $rehash = $dbh->prepare('UPDATE tbladmin SET Password = :password WHERE ID = :id');
        $rehash->execute(array(':password' => bbdmsPasswordHash($password), ':id' => $row['ID']));
    }
    $id = (int)$row['ID'];
    return array('token' => apiIssueToken($dbh, 'admin', $id), 'role' => 'admin', 'user' => apiAdmin($dbh, $id));
}

function apiChangePassword($dbh, $role, $userId, $input)
{
    $current = apiString(apiValue($input, array('currentPassword', 'currentpassword')), 'currentPassword', 200);
    $new = apiPassword(apiValue($input, array('newPassword', 'newpassword')), 'newPassword');
    $table = $role === 'donor' ? 'tblblooddonars' : 'tbladmin';
    $idColumn = $role === 'donor' ? 'id' : 'ID';
    $stmt = $dbh->prepare('SELECT Password FROM ' . $table . ' WHERE ' . $idColumn . ' = :id LIMIT 1');
    $stmt->execute(array(':id' => $userId));
    $row = $stmt->fetch();
    if (!$row || !bbdmsPasswordVerify($current, $row['Password'])) {
        apiError(400, 'Current password is incorrect.');
    }
    $update = $dbh->prepare('UPDATE ' . $table . ' SET Password = :password WHERE ' . $idColumn . ' = :id');
    $update->execute(array(':password' => bbdmsPasswordHash($new), ':id' => $userId));
    return array('changed' => true);
}

function apiResetPassword($dbh, $input)
{
    $role = apiString(apiValue($input, array('role')), 'role', 10);
    if (!in_array($role, array('donor', 'admin'), true)) {
        apiError(400, 'role must be donor or admin.');
    }

    $email = apiEmail(apiValue($input, array('email')));
    $mobile = apiString(apiValue($input, array('mobileNumber', 'mobile')), 'mobileNumber', 30);
    $password = apiPassword(apiValue($input, array('newPassword', 'password')), 'newPassword');
    $table = $role === 'donor' ? 'tblblooddonars' : 'tbladmin';
    $idColumn = $role === 'donor' ? 'id' : 'ID';
    $emailColumn = $role === 'donor' ? 'EmailId' : 'Email';

    $lookup = $dbh->prepare(
        'SELECT ' . $idColumn . ' AS id FROM ' . $table .
        ' WHERE ' . $emailColumn . ' = :email AND MobileNumber = :mobile LIMIT 2'
    );
    $lookup->execute(array(':email' => $email, ':mobile' => $mobile));
    $matches = $lookup->fetchAll();
    if (count($matches) !== 1) {
        apiError(400, 'The email and mobile number did not match an account.');
    }
    $userId = (int)$matches[0]['id'];

    $dbh->beginTransaction();
    try {
        $update = $dbh->prepare('UPDATE ' . $table . ' SET Password = :password WHERE ' . $idColumn . ' = :id');
        $update->execute(array(':password' => bbdmsPasswordHash($password), ':id' => $userId));
        $revoke = $dbh->prepare('UPDATE api_access_tokens SET revoked_at = UTC_TIMESTAMP() WHERE role = :role AND user_id = :id AND revoked_at IS NULL');
        $revoke->execute(array(':role' => $role, ':id' => $userId));
        $dbh->commit();
    } catch (Exception $error) {
        if ($dbh->inTransaction()) {
            $dbh->rollBack();
        }
        throw $error;
    }

    return array('passwordReset' => true);
}

$route = isset($_GET['route']) ? trim((string)$_GET['route'], '/') : '';
$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper($_SERVER['REQUEST_METHOD']) : 'GET';
$input = apiBody();

try {
    if ($route === 'health') {
        apiRequireMethod($method, array('GET'));
        apiRespond(200, true, array('status' => 'ok'));
    }

    if ($route === 'blood-groups' || $route === 'public/blood-groups') {
        apiRequireMethod($method, array('GET'));
        $stmt = $dbh->query('SELECT id, BloodGroup AS bloodGroup, PostingDate AS createdAt FROM tblbloodgroup ORDER BY BloodGroup');
        apiRespond(200, true, $stmt->fetchAll());
    }

    if ($route === 'public/pages') {
        apiRequireMethod($method, array('GET'));
        $type = apiString(isset($_GET['type']) ? $_GET['type'] : null, 'type', 30);
        if (!in_array($type, array('aboutus', 'donor'), true)) {
            apiError(400, 'type is invalid.');
        }
        $stmt = $dbh->prepare('SELECT PageName AS pageName, type, detail FROM tblpages WHERE type = :type LIMIT 1');
        $stmt->execute(array(':type' => $type));
        $page = $stmt->fetch();
        if (!$page) {
            apiError(404, 'Page not found.');
        }
        apiRespond(200, true, $page);
    }

    if ($route === 'donors/search' || $route === 'public/donors') {
        apiRequireMethod($method, array('GET'));
        $group = isset($_GET['bloodGroup']) ? apiString($_GET['bloodGroup'], 'bloodGroup', 10) : null;
        $location = isset($_GET['location']) ? apiString($_GET['location'], 'location', 100) : null;
        $sql = 'SELECT id, FullName AS name, Gender AS gender, Age AS age, BloodGroup AS bloodGroup, Address AS address, status, PostingDate AS createdAt FROM tblblooddonars WHERE status = 1';
        $params = array();
        if ($group !== null) {
            $sql .= ' AND BloodGroup = :group';
            $params[':group'] = apiBloodGroup($dbh, $group);
        }
        if ($location !== null) {
            $sql .= ' AND Address LIKE :location';
            $params[':location'] = '%' . $location . '%';
        }
        $sql .= ' ORDER BY FullName LIMIT 100';
        $stmt = $dbh->prepare($sql);
        $stmt->execute($params);
        apiRespond(200, true, $stmt->fetchAll());
    }

    if ($route === 'blood-requests' || $route === 'public/blood-requests') {
        apiRequireMethod($method, array('POST'));
        $donorId = apiId(apiValue($input, array('donorId', 'BloodDonarID')), 'donorId');
        $donorCheck = $dbh->prepare('SELECT id FROM tblblooddonars WHERE id = :id AND status = 1 LIMIT 1');
        $donorCheck->execute(array(':id' => $donorId));
        if (!$donorCheck->fetchColumn()) {
            apiError(404, 'Active donor not found.');
        }
        $name = apiString(apiValue($input, array('name', 'fullName')), 'name', 100);
        $email = apiEmail(apiValue($input, array('email', 'emailId')));
        $contact = apiString(apiValue($input, array('contactNumber', 'mobileNumber')), 'contactNumber', 30);
        $requiredFor = apiString(apiValue($input, array('bloodRequiredFor', 'bloodRequirefor', 'requiredFor')), 'bloodRequiredFor', 150);
        $message = apiString(apiValue($input, array('message')), 'message', 1000, false);
        $stmt = $dbh->prepare('INSERT INTO tblbloodrequirer (BloodDonarID, name, EmailId, ContactNumber, BloodRequirefor, Message) VALUES (:donor, :name, :email, :contact, :required_for, :message)');
        $stmt->execute(array(':donor' => $donorId, ':name' => $name, ':email' => $email, ':contact' => $contact, ':required_for' => $requiredFor, ':message' => $message));
        apiRespond(201, true, array('id' => (int)$dbh->lastInsertId()));
    }

    if ($route === 'donor/register') {
        apiRequireMethod($method, array('POST'));
        $id = apiCreateDonor($dbh, $input, true);
        apiRespond(201, true, array('token' => apiIssueToken($dbh, 'donor', $id), 'role' => 'donor', 'user' => apiDonor($dbh, $id)));
    }
    if ($route === 'auth/register') {
        apiRequireMethod($method, array('POST'));
        $id = apiCreateDonor($dbh, $input, true);
        apiRespond(201, true, array('token' => apiIssueToken($dbh, 'donor', $id), 'role' => 'donor', 'user' => apiDonor($dbh, $id)));
    }
    if ($route === 'donor/login') {
        apiRequireMethod($method, array('POST'));
        apiRespond(200, true, apiDonorLogin($dbh, $input));
    }
    if ($route === 'auth/login') {
        apiRequireMethod($method, array('POST'));
        $role = apiString(apiValue($input, array('role')), 'role', 10);
        if ($role === 'donor') {
            $input['email'] = apiValue($input, array('identifier', 'email'));
            apiRespond(200, true, apiDonorLogin($dbh, $input));
        }
        if ($role === 'admin') {
            $input['username'] = apiValue($input, array('identifier', 'username'));
            apiRespond(200, true, apiAdminLogin($dbh, $input));
        }
        apiError(400, 'role must be donor or admin.');
    }
    if ($route === 'auth/reset-password') {
        apiRequireMethod($method, array('POST'));
        apiRespond(200, true, apiResetPassword($dbh, $input));
    }
    if ($route === 'auth/me') {
        apiRequireMethod($method, array('GET'));
        $auth = apiAuthenticateAny($dbh);
        $user = $auth['role'] === 'donor' ? apiDonor($dbh, $auth['userId']) : apiAdmin($dbh, $auth['userId']);
        apiRespond(200, true, array('role' => $auth['role'], 'user' => $user));
    }
    if ($route === 'auth/logout') {
        apiRequireMethod($method, array('POST'));
        $auth = apiAuthenticateAny($dbh);
        $stmt = $dbh->prepare('UPDATE api_access_tokens SET revoked_at = UTC_TIMESTAMP() WHERE id = :id');
        $stmt->execute(array(':id' => $auth['tokenId']));
        apiRespond(200, true, array('loggedOut' => true));
    }
    if (strpos($route, 'donor/') === 0 && !in_array($route, array('donor/register', 'donor/login'), true)) {
        $auth = apiAuthenticate($dbh, 'donor');
        if ($route === 'donor/me' || $route === 'donor/profile') {
            apiRequireMethod($method, $route === 'donor/me' ? array('GET') : array('GET', 'PUT'));
            if ($method === 'PUT') {
                $user = apiUpdateProfile($dbh, 'donor', $auth['userId'], $input);
                apiRespond(200, true, $route === 'donor/me' ? array('role' => 'donor', 'user' => $user) : $user);
            }
            $user = apiDonor($dbh, $auth['userId']);
            apiRespond(200, true, $route === 'donor/me' ? array('role' => 'donor', 'user' => $user) : $user);
        }
        if ($route === 'donor/logout') {
            apiRequireMethod($method, array('POST'));
            $stmt = $dbh->prepare('UPDATE api_access_tokens SET revoked_at = UTC_TIMESTAMP() WHERE id = :id');
            $stmt->execute(array(':id' => $auth['tokenId']));
            apiRespond(200, true, array('loggedOut' => true));
        }
        if ($route === 'donor/change-password') {
            apiRequireMethod($method, array('POST'));
            apiRespond(200, true, apiChangePassword($dbh, 'donor', $auth['userId'], $input));
        }
        if ($route === 'donor/requests') {
            apiRequireMethod($method, array('GET'));
            $stmt = $dbh->prepare('SELECT ID AS id, name, EmailId AS email, ContactNumber AS contactNumber, BloodRequirefor AS bloodRequiredFor, Message AS message, ApplyDate AS createdAt FROM tblbloodrequirer WHERE BloodDonarID = :id ORDER BY ApplyDate DESC');
            $stmt->execute(array(':id' => $auth['userId']));
            apiRespond(200, true, $stmt->fetchAll());
        }
        apiError(404, 'Route not found.');
    }

    if ($route === 'admin/login') {
        apiRequireMethod($method, array('POST'));
        apiRespond(200, true, apiAdminLogin($dbh, $input));
    }
    if (strpos($route, 'admin/') === 0) {
        $auth = apiAuthenticate($dbh, 'admin');
        $adminId = $auth['userId'];

        if ($route === 'admin/me') {
            apiRequireMethod($method, array('GET'));
            apiRespond(200, true, array('role' => 'admin', 'user' => apiAdmin($dbh, $adminId)));
        }
        if ($route === 'admin/logout') {
            apiRequireMethod($method, array('POST'));
            $stmt = $dbh->prepare('UPDATE api_access_tokens SET revoked_at = UTC_TIMESTAMP() WHERE id = :id');
            $stmt->execute(array(':id' => $auth['tokenId']));
            apiRespond(200, true, array('loggedOut' => true));
        }
        if ($route === 'admin/dashboard') {
            apiRequireMethod($method, array('GET'));
            $counts = array();
            $counts['donors'] = (int)$dbh->query('SELECT COUNT(*) FROM tblblooddonars')->fetchColumn();
            $counts['activeDonors'] = (int)$dbh->query('SELECT COUNT(*) FROM tblblooddonars WHERE status = 1')->fetchColumn();
            $counts['bloodGroups'] = (int)$dbh->query('SELECT COUNT(*) FROM tblbloodgroup')->fetchColumn();
            $counts['bloodRequests'] = (int)$dbh->query('SELECT COUNT(*) FROM tblbloodrequirer')->fetchColumn();
            $counts['contactQueries'] = (int)$dbh->query('SELECT COUNT(*) FROM tblcontactusquery')->fetchColumn();
            $counts['unreadContactQueries'] = (int)$dbh->query('SELECT COUNT(*) FROM tblcontactusquery WHERE status = 0')->fetchColumn();
            $groups = $dbh->query('SELECT BloodGroup AS bloodGroup, COUNT(*) AS count FROM tblblooddonars WHERE status = 1 GROUP BY BloodGroup ORDER BY BloodGroup')->fetchAll();
            apiRespond(200, true, array('counts' => $counts, 'donorsByBloodGroup' => $groups));
        }
        if ($route === 'admin/donors' || $route === 'admin/donors/list' || $route === 'admin/donors/create') {
            if ($route === 'admin/donors/list') {
                apiRequireMethod($method, array('GET'));
            } elseif ($route === 'admin/donors/create') {
                apiRequireMethod($method, array('POST'));
            }
            apiRequireMethod($method, array('GET', 'POST'));
            if ($method === 'POST') {
                $id = apiCreateDonor($dbh, $input, true);
                apiRespond(201, true, apiDonor($dbh, $id));
            }
            $status = isset($_GET['status']) ? apiString($_GET['status'], 'status', 1) : null;
            if ($status !== null && !in_array($status, array('0', '1'), true)) {
                apiError(400, 'status must be 0 or 1.');
            }
            $search = isset($_GET['query']) ? apiString($_GET['query'], 'query', 100, false) : '';
            $sql = 'SELECT id, FullName AS name, MobileNumber AS mobileNumber, EmailId AS email, Gender AS gender, Age AS age, BloodGroup AS bloodGroup, Address AS address, Message AS message, status, PostingDate AS createdAt FROM tblblooddonars';
            $conditions = array();
            $params = array();
            if ($status !== null) {
                $conditions[] = 'status = :status';
                $params[':status'] = $status;
            }
            if ($search !== '') {
                $conditions[] = '(FullName LIKE :name_query OR MobileNumber LIKE :mobile_query OR EmailId LIKE :email_query)';
                $pattern = '%' . $search . '%';
                $params[':name_query'] = $pattern;
                $params[':mobile_query'] = $pattern;
                $params[':email_query'] = $pattern;
            }
            if ($conditions) {
                $sql .= ' WHERE ' . implode(' AND ', $conditions);
            }
            $sql .= ' ORDER BY id DESC';
            $stmt = $dbh->prepare($sql);
            $stmt->execute($params);
            apiRespond(200, true, $stmt->fetchAll());
        }
        if ($route === 'admin/donors/update') {
            apiRequireMethod($method, array('PUT', 'PATCH'));
            $id = apiId(apiValue($input, array('id', 'donorId'), isset($_GET['id']) ? $_GET['id'] : null));
            apiDonor($dbh, $id);
            unset($input['id'], $input['donorId']);
            apiRespond(200, true, apiUpdateProfile($dbh, 'donor', $id, $input));
        }
        if ($route === 'admin/donors/visibility') {
            apiRequireMethod($method, array('PATCH', 'PUT'));
            $id = apiId(apiValue($input, array('id', 'donorId'), isset($_GET['id']) ? $_GET['id'] : null));
            $status = apiValue($input, array('status', 'visible'));
            if (!in_array((string)$status, array('0', '1'), true)) {
                apiError(400, 'status must be 0 or 1.');
            }
            $stmt = $dbh->prepare('UPDATE tblblooddonars SET status = :status WHERE id = :id');
            $stmt->execute(array(':status' => (int)$status, ':id' => $id));
            apiRespond(200, true, apiDonor($dbh, $id));
        }
        if ($route === 'admin/donors/delete') {
            apiRequireMethod($method, array('DELETE'));
            $id = apiId(apiValue($input, array('id', 'donorId'), isset($_GET['id']) ? $_GET['id'] : null));
            $dbh->beginTransaction();
            $stmt = $dbh->prepare('DELETE FROM tblbloodrequirer WHERE BloodDonarID = :id');
            $stmt->execute(array(':id' => $id));
            $stmt = $dbh->prepare('DELETE FROM api_access_tokens WHERE role = :role AND user_id = :id');
            $stmt->execute(array(':role' => 'donor', ':id' => $id));
            $stmt = $dbh->prepare('DELETE FROM tblblooddonars WHERE id = :id');
            $stmt->execute(array(':id' => $id));
            if ($stmt->rowCount() === 0) {
                $dbh->rollBack();
                apiError(404, 'Donor not found.');
            }
            $dbh->commit();
            apiRespond(200, true, array('deleted' => true));
        }
        if ($route === 'admin/blood-groups' || $route === 'admin/blood-groups/list' || $route === 'admin/blood-groups/create') {
            if ($route === 'admin/blood-groups/list') {
                apiRequireMethod($method, array('GET'));
            } elseif ($route === 'admin/blood-groups/create') {
                apiRequireMethod($method, array('POST'));
            }
            apiRequireMethod($method, array('GET', 'POST'));
            if ($method === 'GET') {
                apiRespond(200, true, $dbh->query('SELECT id, BloodGroup AS bloodGroup, PostingDate AS createdAt FROM tblbloodgroup ORDER BY BloodGroup')->fetchAll());
            }
            $group = apiString(apiValue($input, array('bloodGroup', 'name')), 'bloodGroup', 10);
            $group = strtoupper($group);
            if (!in_array($group, array('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'), true)) {
                apiError(400, 'bloodGroup is invalid.');
            }
            $exists = $dbh->prepare('SELECT id FROM tblbloodgroup WHERE BloodGroup = :group LIMIT 1');
            $exists->execute(array(':group' => $group));
            if ($exists->fetchColumn()) {
                apiError(409, 'Blood group already exists.');
            }
            $stmt = $dbh->prepare('INSERT INTO tblbloodgroup (BloodGroup) VALUES (:group)');
            $stmt->execute(array(':group' => $group));
            apiRespond(201, true, array('id' => (int)$dbh->lastInsertId(), 'bloodGroup' => $group));
        }
        if ($route === 'admin/blood-groups/delete') {
            apiRequireMethod($method, array('DELETE'));
            $id = apiId(apiValue($input, array('id'), isset($_GET['id']) ? $_GET['id'] : null));
            $exists = $dbh->prepare('SELECT BloodGroup FROM tblbloodgroup WHERE id = :id LIMIT 1');
            $exists->execute(array(':id' => $id));
            $group = $exists->fetchColumn();
            if (!$group) {
                apiError(404, 'Blood group not found.');
            }
            $used = $dbh->prepare('SELECT COUNT(*) FROM tblblooddonars WHERE BloodGroup = :group');
            $used->execute(array(':group' => $group));
            if ((int)$used->fetchColumn() > 0) {
                apiError(409, 'Blood group is assigned to donors.');
            }
            $stmt = $dbh->prepare('DELETE FROM tblbloodgroup WHERE id = :id');
            $stmt->execute(array(':id' => $id));
            apiRespond(200, true, array('deleted' => true));
        }
        if ($route === 'admin/requests' || $route === 'admin/requests/list' || $route === 'admin/requests/search') {
            apiRequireMethod($method, array('GET'));
            $search = isset($_GET['search']) ? apiString($_GET['search'], 'search', 100, false) : '';
            $sql = 'SELECT r.ID AS id, r.BloodDonarID AS donorId, d.FullName AS donorName, d.MobileNumber AS donorMobileNumber, r.name AS requesterName, r.EmailId AS requesterEmail, r.ContactNumber AS requesterContactNumber, r.BloodRequirefor AS bloodRequiredFor, r.Message AS message, r.ApplyDate AS createdAt FROM tblbloodrequirer r JOIN tblblooddonars d ON d.id = r.BloodDonarID';
            $params = array();
            if ($search !== '') {
                    $sql .= ' WHERE d.FullName LIKE :search_donor OR d.MobileNumber LIKE :search_mobile OR r.name LIKE :search_requester OR r.ContactNumber LIKE :search_contact';
                    $pattern = '%' . $search . '%';
                    $params[':search_donor'] = $pattern;
                    $params[':search_mobile'] = $pattern;
                    $params[':search_requester'] = $pattern;
                    $params[':search_contact'] = $pattern;
            }
            $sql .= ' ORDER BY r.ApplyDate DESC LIMIT 500';
            $stmt = $dbh->prepare($sql);
            $stmt->execute($params);
            apiRespond(200, true, $stmt->fetchAll());
        }
        if ($route === 'admin/contact-queries' || $route === 'admin/contact-queries/list') {
            apiRequireMethod($method, array('GET'));
            apiRespond(200, true, $dbh->query('SELECT id, name, EmailId AS email, ContactNumber AS contactNumber, Message AS message, PostingDate AS createdAt, status FROM tblcontactusquery ORDER BY PostingDate DESC')->fetchAll());
        }
        if ($route === 'admin/contact-queries/read') {
            apiRequireMethod($method, array('PUT', 'PATCH'));
            $id = apiId(apiValue($input, array('id'), isset($_GET['id']) ? $_GET['id'] : null));
            $stmt = $dbh->prepare('UPDATE tblcontactusquery SET status = 1 WHERE id = :id');
            $stmt->execute(array(':id' => $id));
            if ($stmt->rowCount() === 0) {
                $check = $dbh->prepare('SELECT id FROM tblcontactusquery WHERE id = :id');
                $check->execute(array(':id' => $id));
                if (!$check->fetchColumn()) {
                    apiError(404, 'Contact query not found.');
                }
            }
            apiRespond(200, true, array('id' => $id, 'read' => true));
        }
        if ($route === 'admin/contact-queries/delete') {
            apiRequireMethod($method, array('DELETE'));
            $id = apiId(apiValue($input, array('id'), isset($_GET['id']) ? $_GET['id'] : null));
            $stmt = $dbh->prepare('DELETE FROM tblcontactusquery WHERE id = :id');
            $stmt->execute(array(':id' => $id));
            if ($stmt->rowCount() === 0) {
                apiError(404, 'Contact query not found.');
            }
            apiRespond(200, true, array('deleted' => true));
        }
        if ($route === 'admin/contact-info' || $route === 'admin/contact-info/get' || $route === 'admin/contact-info/update') {
            if ($route === 'admin/contact-info/get') {
                apiRequireMethod($method, array('GET'));
            } elseif ($route === 'admin/contact-info/update') {
                apiRequireMethod($method, array('PUT'));
            }
            apiRequireMethod($method, array('GET', 'PUT'));
            if ($method === 'GET') {
                $info = $dbh->query('SELECT id, Address AS address, EmailId AS email, ContactNo AS contactNumber FROM tblcontactusinfo ORDER BY id LIMIT 1')->fetch();
                apiRespond(200, true, $info ? $info : array());
            }
            $address = apiString(apiValue($input, array('address')), 'address', 500);
            $email = apiEmail(apiValue($input, array('email')));
            $contact = apiString(apiValue($input, array('contactNumber', 'contactNo')), 'contactNumber', 30);
            $info = $dbh->query('SELECT id FROM tblcontactusinfo ORDER BY id LIMIT 1')->fetch();
            if (!$info) {
                apiError(404, 'Contact information record not found.');
            }
            $stmt = $dbh->prepare('UPDATE tblcontactusinfo SET Address = :address, EmailId = :email, ContactNo = :contact WHERE id = :id');
            $stmt->execute(array(':address' => $address, ':email' => $email, ':contact' => $contact, ':id' => $info['id']));
            apiRespond(200, true, array('id' => (int)$info['id'], 'address' => $address, 'email' => $email, 'contactNumber' => $contact));
        }
        if ($route === 'admin/pages' || $route === 'admin/pages/list') {
            apiRequireMethod($method, array('GET'));
            apiRespond(200, true, $dbh->query("SELECT id, PageName AS pageName, type, detail FROM tblpages WHERE type IN ('aboutus', 'donor', 'contactus') ORDER BY id")->fetchAll());
        }
        if ($route === 'admin/pages/update') {
            apiRequireMethod($method, array('PUT', 'PATCH'));
            $type = apiString(apiValue($input, array('type', 'pageType')), 'type', 30);
            if (!in_array($type, array('aboutus', 'donor', 'contactus'), true)) {
                apiError(400, 'type is invalid.');
            }
            $detail = apiString(apiValue($input, array('detail')), 'detail', 20000, false);
            $stmt = $dbh->prepare('UPDATE tblpages SET detail = :detail WHERE type = :type');
            $stmt->execute(array(':detail' => $detail, ':type' => $type));
            if ($stmt->rowCount() === 0) {
                $check = $dbh->prepare('SELECT id FROM tblpages WHERE type = :type');
                $check->execute(array(':type' => $type));
                if (!$check->fetchColumn()) {
                    apiError(404, 'Page not found.');
                }
            }
            $stmt = $dbh->prepare('SELECT id, PageName AS pageName, type, detail FROM tblpages WHERE type = :type');
            $stmt->execute(array(':type' => $type));
            apiRespond(200, true, $stmt->fetch());
        }
        if ($route === 'admin/profile' || $route === 'admin/profile/get' || $route === 'admin/profile/update') {
            if ($route === 'admin/profile/get') {
                apiRequireMethod($method, array('GET'));
            } elseif ($route === 'admin/profile/update') {
                apiRequireMethod($method, array('PUT'));
            }
            apiRequireMethod($method, array('GET', 'PUT'));
            if ($method === 'PUT') {
                apiRespond(200, true, apiUpdateProfile($dbh, 'admin', $adminId, $input));
            }
            apiRespond(200, true, apiAdmin($dbh, $adminId));
        }
        if ($route === 'admin/change-password') {
            apiRequireMethod($method, array('POST'));
            apiRespond(200, true, apiChangePassword($dbh, 'admin', $adminId, $input));
        }
        apiError(404, 'Route not found.');
    }

    apiError(404, 'Route not found.');
} catch (PDOException $e) {
    if ($dbh->inTransaction()) {
        $dbh->rollBack();
    }
    apiError(500, 'The request could not be completed.');
} catch (Throwable $e) {
    if ($dbh->inTransaction()) {
        $dbh->rollBack();
    }
    apiError(500, 'The request could not be completed.');
}
